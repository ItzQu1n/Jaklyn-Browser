import { app, DownloadItem, Session, shell } from 'electron';
import * as path from 'path';
import { DownloadState } from '../shared/types';

export class DownloadManager {
  private entries = new Map<string, DownloadState>();
  private items = new Map<string, DownloadItem>();
  private nextId = 1;

  constructor(private readonly onUpdate: (downloads: DownloadState[]) => void) {}

  init(ses: Session): void {
    ses.on('will-download', (_event, item) => {
      const id = String(this.nextId++);
      this.items.set(id, item);

      const state: DownloadState = {
        id,
        filename: item.getFilename(),
        url: item.getURL(),
        savePath: item.getSavePath() || path.join(app.getPath('downloads'), item.getFilename()),
        totalBytes: item.getTotalBytes(),
        receivedBytes: item.getReceivedBytes(),
        state: 'progressing',
        paused: false,
      };
      this.entries.set(id, state);
      this.emit();

      item.on('updated', (_e, status) => {
        const entry = this.entries.get(id);
        if (!entry) return;
        entry.receivedBytes = item.getReceivedBytes();
        entry.totalBytes = item.getTotalBytes();
        entry.paused = item.isPaused();
        entry.state = status === 'interrupted' ? 'interrupted' : 'progressing';
        this.emit();
      });

      item.once('done', (_e, status) => {
        const entry = this.entries.get(id);
        if (!entry) return;
        entry.receivedBytes = item.getReceivedBytes();
        entry.totalBytes = item.getTotalBytes();
        entry.savePath = item.getSavePath() || entry.savePath;
        entry.paused = false;
        entry.state = status; // 'completed' | 'cancelled' | 'interrupted'
        this.items.delete(id);
        this.emit();
      });
    });
  }

  /** Forget the recorded downloads (files on disk are untouched). */
  clearEntries(): void {
    this.entries.clear();
    this.emit();
  }

  getEntries(): DownloadState[] {
    return [...this.entries.values()];
  }

  pause(id: string): void {
    this.items.get(id)?.pause();
  }

  resume(id: string): void {
    this.items.get(id)?.resume();
  }

  cancel(id: string): void {
    this.items.get(id)?.cancel();
  }

  openFile(savePath: string): void {
    if (savePath) void shell.openPath(savePath);
  }

  showFile(savePath: string): void {
    if (savePath) shell.showItemInFolder(savePath);
  }

  openFolder(): void {
    void shell.openPath(app.getPath('downloads'));
  }

  private emit(): void {
    this.onUpdate(this.getEntries());
  }
}
