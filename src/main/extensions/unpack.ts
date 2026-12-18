import * as fs from 'fs';
import * as path from 'path';
import AdmZip from 'adm-zip';
import { ExtensionError } from './manifest';

export interface UnpackOptions {
  /** Maximum total uncompressed size in bytes. */
  maxBytes?: number;
}

const DEFAULT_MAX_BYTES = 200 * 1024 * 1024;

/**
 * Unpack an extension from a directory, .zip or .crx into targetDir.
 * Archive entries are checked for path traversal and total size first.
 */
export async function unpackExtension(
  source: string,
  targetDir: string,
  options: UnpackOptions = {},
): Promise<void> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const stat = fs.statSync(source, { throwIfNoEntry: false });
  if (!stat) throw new ExtensionError('Extension source not found');

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  if (stat.isDirectory()) {
    fs.cpSync(source, targetDir, { recursive: true });
    return;
  }

  try {
    const file = fs.readFileSync(source);
    const zip = new AdmZip(stripCrxHeader(file));
    const resolvedTarget = path.resolve(targetDir);

    let total = 0;
    for (const entry of zip.getEntries()) {
      const name = entry.entryName.replace(/\\/g, '/');
      const destination = path.resolve(resolvedTarget, name);
      if (destination !== resolvedTarget && !destination.startsWith(resolvedTarget + path.sep)) {
        throw new ExtensionError(`Extension archive contains an unsafe path: ${entry.entryName}`);
      }
      total += entry.header.size;
      if (total > maxBytes) throw new ExtensionError('Extension archive is too large');
    }

    zip.extractAllTo(resolvedTarget, true);
  } catch (error) {
    fs.rmSync(targetDir, { recursive: true, force: true });
    if (error instanceof ExtensionError) throw error;
    throw new ExtensionError('Unsupported or corrupt extension archive');
  }
}

/** .crx files are a small header followed by a zip payload. */
function stripCrxHeader(buffer: Buffer): Buffer {
  if (buffer.length < 16 || buffer.toString('ascii', 0, 4) !== 'Cr24') return buffer;

  const version = buffer.readUInt32LE(4);
  if (version === 2) {
    const publicKeyLength = buffer.readUInt32LE(8);
    const signatureLength = buffer.readUInt32LE(12);
    return buffer.subarray(16 + publicKeyLength + signatureLength);
  }
  if (version === 3) {
    const headerSize = buffer.readUInt32LE(8);
    return buffer.subarray(12 + headerSize);
  }
  throw new ExtensionError('Unsupported CRX version');
}
