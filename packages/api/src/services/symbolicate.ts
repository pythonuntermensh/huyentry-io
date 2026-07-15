import { basename } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { GREATEST_LOWER_BOUND, TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import { db, schema } from '../db';
import { getFile } from '../db/minio';
import type { EventFrame } from '../utils/event';

const { sourceMaps } = schema;

export type SymbolicationStatus = 'not_applicable' | 'missing' | 'failed' | 'symbolicated';

function mapFilename(filename: string): string {
  const path = filename.split(/[?#]/, 1)[0];
  return `${basename(path)}.map`;
}

function cleanSource(source: string): string {
  return source.replace(/^webpack:\/\//, '').split(/[?#]/, 1)[0];
}

export function symbolicateFrame(frame: EventFrame, rawMap: string): EventFrame | null {
  if (!frame.filename || !frame.lineno) return null;
  const map = new TraceMap(JSON.parse(rawMap));
  const original = originalPositionFor(map, {
    line: frame.lineno,
    column: Math.max(0, (frame.colno || 1) - 1),
    bias: GREATEST_LOWER_BOUND,
  });
  if (!original.source || original.line == null) return null;
  return {
    ...frame,
    original_filename: frame.filename,
    original_lineno: frame.lineno,
    original_colno: frame.colno,
    filename: cleanSource(original.source),
    function: original.name || frame.function,
    lineno: original.line,
    colno: original.column == null ? undefined : original.column + 1,
  };
}

export async function symbolicateFrames(
  projectId: string,
  release: string | undefined,
  frames: EventFrame[],
): Promise<{ frames: EventFrame[]; status: SymbolicationStatus }> {
  if (!release || frames.length === 0) return { frames, status: 'not_applicable' };

  const records = await db.select()
    .from(sourceMaps)
    .where(and(eq(sourceMaps.projectId, projectId), eq(sourceMaps.release, release)));
  if (records.length === 0) return { frames, status: 'missing' };

  const byFilename = new Map(records.map(record => [record.filename, record]));
  const loaded = new Map<string, string | null>();
  let mapped = 0;
  let failed = false;

  const result: EventFrame[] = [];
  for (const frame of frames) {
    if (!frame.filename) {
      result.push(frame);
      continue;
    }
    const record = byFilename.get(mapFilename(frame.filename));
    if (!record) {
      result.push(frame);
      continue;
    }
    try {
      let rawMap = loaded.get(record.minioPath);
      if (rawMap === undefined) {
        const buffer = await getFile(record.minioPath);
        rawMap = buffer?.toString('utf8') || null;
        loaded.set(record.minioPath, rawMap);
      }
      if (!rawMap) {
        failed = true;
        result.push(frame);
        continue;
      }
      const symbolicated = symbolicateFrame(frame, rawMap);
      if (symbolicated) {
        mapped += 1;
        result.push(symbolicated);
      } else {
        result.push(frame);
      }
    } catch {
      failed = true;
      result.push(frame);
    }
  }

  return { frames: result, status: mapped > 0 ? 'symbolicated' : failed ? 'failed' : 'missing' };
}
