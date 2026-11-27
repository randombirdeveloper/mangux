import { Platform, Share } from 'react-native';

export const EXPORT_TEMP_FILE_PREFIX = 'mangux-export-';
export const EXPORT_TEMP_FILE_SUFFIX = '.json';

export interface ExportFileSystemPort {
  readonly cacheDirectory: string | null;
  readonly writeAsStringAsync: (fileUri: string, contents: string) => Promise<void>;
  readonly readDirectoryAsync: (dirUri: string) => Promise<string[]>;
  readonly deleteAsync: (
    fileUri: string,
    options?: { readonly idempotent?: boolean },
  ) => Promise<void>;
}

export interface ExportSharingPort {
  readonly isAvailableAsync: () => Promise<boolean>;
  readonly shareAsync: (
    url: string,
    options?: {
      readonly mimeType?: string;
      readonly UTI?: string;
      readonly dialogTitle?: string;
    },
  ) => Promise<void>;
}

export interface ExportDeliveryPorts {
  readonly platformOs?: string | undefined;
  readonly fileSystem?: ExportFileSystemPort | null | undefined;
  readonly sharing?: ExportSharingPort | null | undefined;
  readonly nativeShare?:
    | ((input: { readonly message: string; readonly title?: string }) => Promise<unknown>)
    | undefined;
  readonly webDownload?: ((jsonText: string, fileName: string) => void) | undefined;
  readonly nowMs?: (() => number) | undefined;
}

export type ExportDeliveryChannel = 'webDownload' | 'nativeFileShare' | 'nativeTextShare';

export interface ExportDeliveryResult {
  readonly delivered: true;
  readonly channel: ExportDeliveryChannel;
  readonly fileName: string;
}

async function loadDefaultFileSystemPort(): Promise<ExportFileSystemPort | null> {
  try {
    const fsModule = await import('expo-file-system/legacy');
    if (
      typeof fsModule.writeAsStringAsync !== 'function' ||
      typeof fsModule.readDirectoryAsync !== 'function' ||
      typeof fsModule.deleteAsync !== 'function'
    ) {
      return null;
    }
    return {
      cacheDirectory: fsModule.cacheDirectory ?? null,
      writeAsStringAsync: (fileUri, contents) => fsModule.writeAsStringAsync(fileUri, contents),
      readDirectoryAsync: (dirUri) => fsModule.readDirectoryAsync(dirUri),
      deleteAsync: (fileUri, options) => fsModule.deleteAsync(fileUri, options),
    };
  } catch {
    return null;
  }
}

async function loadDefaultSharingPort(): Promise<ExportSharingPort | null> {
  try {
    const sharingModule = await import('expo-sharing');
    if (
      typeof sharingModule.isAvailableAsync !== 'function' ||
      typeof sharingModule.shareAsync !== 'function'
    ) {
      return null;
    }
    return {
      isAvailableAsync: () => sharingModule.isAvailableAsync(),
      shareAsync: (url, options) => sharingModule.shareAsync(url, options),
    };
  } catch {
    return null;
  }
}

function triggerDefaultWebBlobDownload(jsonText: string, fileName: string): boolean {
  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    typeof URL.revokeObjectURL !== 'function'
  ) {
    return false;
  }

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function normalizeCacheDir(cacheDirectory: string): string {
  return cacheDirectory.endsWith('/') ? cacheDirectory : `${cacheDirectory}/`;
}

export async function deliverExportJson(
  envelope: unknown,
  ports: ExportDeliveryPorts = {},
): Promise<ExportDeliveryResult> {
  const platformOs = ports.platformOs ?? Platform.OS;
  const nowMs = (ports.nowMs ?? Date.now)();
  const fileName = `${EXPORT_TEMP_FILE_PREFIX}${nowMs}${EXPORT_TEMP_FILE_SUFFIX}`;
  const jsonText = JSON.stringify(envelope, null, 2);

  if (platformOs === 'web') {
    if (ports.webDownload !== undefined) {
      ports.webDownload(jsonText, fileName);
      return { delivered: true, channel: 'webDownload', fileName };
    }
    if (triggerDefaultWebBlobDownload(jsonText, fileName)) {
      return { delivered: true, channel: 'webDownload', fileName };
    }
  }

  if (platformOs !== 'web') {
    const fileSystem =
      ports.fileSystem !== undefined ? ports.fileSystem : await loadDefaultFileSystemPort();
    const sharing = ports.sharing !== undefined ? ports.sharing : await loadDefaultSharingPort();

    if (fileSystem !== null && fileSystem.cacheDirectory !== null) {
      const fileUri = `${normalizeCacheDir(fileSystem.cacheDirectory)}${fileName}`;
      try {
        await fileSystem.writeAsStringAsync(fileUri, jsonText);
        if (sharing !== null && (await sharing.isAvailableAsync())) {
          await sharing.shareAsync(fileUri, {
            mimeType: 'application/json',
            UTI: 'public.json',
            dialogTitle: fileName,
          });
          return { delivered: true, channel: 'nativeFileShare', fileName };
        }
      } finally {
        await fileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined);
      }
    }
  }

  const nativeShare =
    ports.nativeShare ??
    ((input: { readonly message: string; readonly title?: string }) => Share.share(input));
  await nativeShare({ message: jsonText, title: fileName });
  return { delivered: true, channel: 'nativeTextShare', fileName };
}

export async function cleanupStaleExportTempFiles(
  ports: Pick<ExportDeliveryPorts, 'platformOs' | 'fileSystem'> = {},
): Promise<number> {
  const platformOs = ports.platformOs ?? Platform.OS;
  if (platformOs === 'web') {
    return 0;
  }

  try {
    const fileSystem =
      ports.fileSystem !== undefined ? ports.fileSystem : await loadDefaultFileSystemPort();
    if (fileSystem === null || fileSystem.cacheDirectory === null) {
      return 0;
    }

    const dirUri = normalizeCacheDir(fileSystem.cacheDirectory);
    const entries = await fileSystem.readDirectoryAsync(dirUri);
    let deletedCount = 0;

    for (const entry of entries) {
      if (entry.startsWith(EXPORT_TEMP_FILE_PREFIX) && entry.endsWith(EXPORT_TEMP_FILE_SUFFIX)) {
        await fileSystem.deleteAsync(`${dirUri}${entry}`, { idempotent: true }).catch(() => undefined);
        deletedCount += 1;
      }
    }

    return deletedCount;
  } catch {
    return 0;
  }
}
