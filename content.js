(() => {
  'use strict';

  // 展開ボタン（data-testid で直接探す。Jira 側で testid が変わったらここを直す）
  const DESCRIPTION_TOGGLE = "button[data-testid='description-field.description-truncation.toggle']";
  const CHILD_SHOW_ALL = "button[data-testid='child-issues-panel.show-all']";

  // 折りたたみボタンを隠すための文言（従来どおり）
  const COLLAPSE_PATTERNS = [
    /サブタスクの表示を減らす/,
    /Show less (subtasks|child work items)/i,
    /詳細説明を非表示/,
    /^(Show less|See less)$/i,
  ];
  const COLLAPSE_CANDIDATES = 'button, a, [role="button"], [role="link"]';

  const HIDDEN_ATTR = 'data-jira-collapse-hidden';
  const STYLE_ID = 'jira-auto-expand-style';
  const DEBOUNCE_MS = 150; // DOM 変化が落ち着いてから実行
  const MAX_WAIT_MS = 500; // 変化が続いても最低この間隔で実行

  // 設定（options.html で変更し、chrome.storage.sync に保存）
  const DEFAULT_SETTINGS = {
    enabled: true, // 全体のオンオフ
    expandDescription: true, // 説明の「さらに表示」を押す
    expandChildIssues: true, // 子課題の「すべて表示」を押す
    hideCollapseButtons: true, // 「表示を減らす」などの折りたたみボタンを隠す
  };
  let settings = { ...DEFAULT_SETTINGS };

  // ページ（URL）ごとに、どの種類の展開ボタンを押したかを覚える。
  // aria-expanded が付かないボタンでも、同じページでは 1 回しか押さないので開閉を繰り返さない。
  // URL が変わった（別の課題を開いた）ら覚えた内容を捨てる。
  let pageKey = '';
  let clickedOnPage = new Map(); // 種類 → 押したときのボタンの文言

  function syncPage() {
    const key = location.pathname + location.search;
    if (key !== pageKey) {
      pageKey = key;
      clickedOnPage = new Map();
    }
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const parent = document.head || document.documentElement;
    if (!parent) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      [${HIDDEN_ATTR}="true"] {
        display: none !important;
        pointer-events: none !important;
      }
    `;
    parent.appendChild(style);
  }

  // 隠したボタンをすべて元に戻す（設定でオフにしたとき）
  function unhideAll() {
    for (const el of document.querySelectorAll(`[${HIDDEN_ATTR}]`)) {
      el.removeAttribute(HIDDEN_ATTR);
    }
  }

  // textContent はレイアウト計算を起こさない（innerText は起こす）
  function getLabel(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function isCollapseLabel(text) {
    return text !== '' && COLLAPSE_PATTERNS.some((p) => p.test(text));
  }

  function hide(el) {
    if (!settings.hideCollapseButtons) return;
    if (el.getAttribute(HIDDEN_ATTR) !== 'true') {
      el.setAttribute(HIDDEN_ATTR, 'true');
    }
  }

  // 展開ボタンの扱い（説明・子課題で共通）
  //  1. aria-expanded="true" か折りたたみ側の文言 → 閉じる側なので隠す
  //  2. このページでまだ押していない → 押して、押したときの文言を覚える
  //  3. 押したあとで文言が変わった → 閉じる側になったとみなして隠す
  //  4. 押したあとで文言が同じ → 何もしない（二度押さない）
  function handleExpandButtons(kind, selector, root) {
    for (const el of root.querySelectorAll(selector)) {
      const label = getLabel(el);

      if (el.getAttribute('aria-expanded') === 'true' || isCollapseLabel(label)) {
        hide(el);
        continue;
      }

      if (!clickedOnPage.has(kind)) {
        if (el.disabled) continue;
        clickedOnPage.set(kind, label);
        el.click();
        continue;
      }

      if (label !== clickedOnPage.get(kind)) hide(el);
    }
  }

  function run() {
    if (!settings.enabled) return;
    const root = document.body;
    if (!root) return;

    if (settings.hideCollapseButtons) ensureStyle();
    syncPage();

    if (settings.expandDescription) {
      handleExpandButtons('description', DESCRIPTION_TOGGLE, root);
    }

    if (settings.expandChildIssues) {
      handleExpandButtons('childIssues', CHILD_SHOW_ALL, root);
    }

    // その他の折りたたみボタンも従来どおり隠す
    if (settings.hideCollapseButtons) {
      for (const el of root.querySelectorAll(COLLAPSE_CANDIDATES)) {
        if (el.getAttribute(HIDDEN_ATTR) === 'true') continue;
        if (isCollapseLabel(getLabel(el))) hide(el);
      }
    }
  }

  // debounce（最大待ち時間つき）。変化が続く画面でも実行が止まらないようにする
  let debounceTimer = 0;
  let firstPendingAt = 0;
  function scheduleRun() {
    const now = Date.now();
    if (!firstPendingAt) firstPendingAt = now;
    clearTimeout(debounceTimer);
    const wait = Math.max(0, Math.min(DEBOUNCE_MS, firstPendingAt + MAX_WAIT_MS - now));
    debounceTimer = setTimeout(() => {
      firstPendingAt = 0;
      run();
    }, wait);
  }

  function startObservers() {
    run();

    const observer = new MutationObserver(scheduleRun);
    observer.observe(document.documentElement, { childList: true, subtree: true });

    // リロード直後の遅延マウント対策（最初の約6秒は高頻度、その後は低頻度）
    let ticks = 0;
    const fastTimer = setInterval(() => {
      run();
      ticks += 1;
      if (ticks >= 20) clearInterval(fastTimer);
    }, 300);

    // 属性や文言だけの変化は observer で拾わないので定期実行で補う
    setInterval(run, 1500);
  }

  // 設定が変わったとき。オフにした機能は元に戻し、オンにした機能はこのページでもう一度動かす
  function applySettings(next) {
    const prev = settings;
    settings = { ...DEFAULT_SETTINGS, ...next };

    const wasHiding = prev.enabled && prev.hideCollapseButtons;
    const nowHiding = settings.enabled && settings.hideCollapseButtons;
    if (wasHiding && !nowHiding) unhideAll();

    const turnedOn = (key) => settings.enabled && settings[key] && !(prev.enabled && prev[key]);
    if (turnedOn('expandDescription')) clickedOnPage.delete('description');
    if (turnedOn('expandChildIssues')) clickedOnPage.delete('childIssues');

    run();
  }

  function loadSettings(callback) {
    const storage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync;
    if (!storage) {
      callback();
      return;
    }
    storage.get(DEFAULT_SETTINGS, (stored) => {
      settings = { ...DEFAULT_SETTINGS, ...(stored || {}) };
      callback();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      const next = { ...settings };
      for (const [key, change] of Object.entries(changes)) {
        if (key in DEFAULT_SETTINGS) next[key] = change.newValue;
      }
      applySettings(next);
    });
  }

  function start() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObservers, { once: true });
    } else {
      startObservers();
    }
    window.addEventListener('load', run, { once: true });
  }

  loadSettings(start);
})();
