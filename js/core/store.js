/**
 * store.js — 集中管理 App 狀態，並整合復原/重做
 *
 * 操作分兩種：
 *  - set(next, { commit: false })：手勢進行中（拖曳、滑桿拖動）即時更新畫面，不記錄
 *  - commit()：手勢結束時才存一筆紀錄 → 一次拖曳只對應一次「復原」
 */
import { History, deepClone } from './history.js';

export function createStore(initial, { transientKeys = [], historyLimit = 100 } = {}) {
  let state = deepClone(initial);
  const history = new History(historyLimit);
  const listeners = new Set();

  const persistent = (s) => {
    const c = deepClone(s);
    for (const k of transientKeys) delete c[k];
    return c;
  };
  const restore = (snap) => {
    const c = deepClone(snap);
    for (const k of transientKeys) c[k] = state[k];
    return c;
  };
  const emit = (reason) => listeners.forEach((fn) => fn(state, reason));

  history.reset(persistent(state));

  return {
    get state() {
      return state;
    },
    set(next, { commit = true, reason = 'set' } = {}) {
      state = next;
      if (commit) history.push(persistent(state));
      emit(reason);
    },
    update(fn, opts) {
      this.set(fn(state), opts);
    },
    commit() {
      if (history.push(persistent(state))) emit('commit');
    },
    undo() {
      history.push(persistent(state)); // 先保存尚未記錄的變更
      const s = history.undo();
      if (!s) return false;
      state = restore(s);
      emit('undo');
      return true;
    },
    redo() {
      const s = history.redo();
      if (!s) return false;
      state = restore(s);
      emit('redo');
      return true;
    },
    canUndo: () => history.canUndo(),
    canRedo: () => history.canRedo(),
    resetHistory() {
      history.reset(persistent(state));
      emit('history');
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
