/**
 * history.js — 復原 / 重做（Undo / Redo）
 *
 * 原理：每次「完成一個操作」（例如手指離開螢幕、滑桿放開）時，
 * 把整份設定的快照存進陣列。index 指向目前的快照。
 *   undo → index - 1；redo → index + 1；
 *   在中間做新操作時，丟掉 index 之後的「未來」快照。
 * 照片本身（大型影像資料）不放進快照，只存照片 ID，所以快照很小。
 */

export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function isEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export class History {
  constructor(limit = 100) {
    this.limit = limit;
    this.stack = [];
    this.index = -1;
  }

  reset(snapshot) {
    this.stack = [deepClone(snapshot)];
    this.index = 0;
  }

  get present() {
    return this.index >= 0 ? deepClone(this.stack[this.index]) : null;
  }

  /** 存入新快照；若與目前快照相同則不存。回傳是否有新增。 */
  push(snapshot) {
    if (this.index >= 0 && isEqual(this.stack[this.index], snapshot)) return false;
    this.stack = this.stack.slice(0, this.index + 1);
    this.stack.push(deepClone(snapshot));
    if (this.stack.length > this.limit) this.stack.shift();
    this.index = this.stack.length - 1;
    return true;
  }

  canUndo() {
    return this.index > 0;
  }

  canRedo() {
    return this.index < this.stack.length - 1;
  }

  undo() {
    if (!this.canUndo()) return null;
    this.index -= 1;
    return deepClone(this.stack[this.index]);
  }

  redo() {
    if (!this.canRedo()) return null;
    this.index += 1;
    return deepClone(this.stack[this.index]);
  }
}
