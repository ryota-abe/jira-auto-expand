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
  const COOLDOWN_MS = 2000;
  const DEBOUNCE_MS = 150; // DOM 変化が落ち着いてから実行
  const MAX_WAIT_MS = 500; // 変化が続いても最低この間隔で実行

  const lastClickedAt = new WeakMap();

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

  // textContent はレイアウト計算を起こさない（innerText は起こす）
  function getLabel(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function isCollapseLabel(text) {
    return text !== '' && COLLAPSE_PATTERNS.some((p) => p.test(text));
  }

  function hide(el) {
    if (el.getAttribute(HIDDEN_ATTR) !== 'true') {
      el.setAttribute(HIDDEN_ATTR, 'true');
    }
  }

  function clickOnce(el, now) {
    if (el.disabled) return;
    const prev = lastClickedAt.get(el) || 0;
    if (now - prev < COOLDOWN_MS) return;
    lastClickedAt.set(el, now);
    el.click();
  }

  function run() {
    ensureStyle();
    const root = document.body;
    if (!root) return;

    const now = Date.now();

    // 説明の「さらに表示」: aria-expanded が true なら閉じる側なので隠す、それ以外は押す
    for (const el of root.querySelectorAll(DESCRIPTION_TOGGLE)) {
      if (el.getAttribute('aria-expanded') === 'true') {
        hide(el);
      } else {
        clickOnce(el, now);
      }
    }

    // 子課題の「すべて表示」: 文言が折りたたみ側なら隠す、それ以外は押す
    for (const el of root.querySelectorAll(CHILD_SHOW_ALL)) {
      if (el.getAttribute('aria-expanded') === 'true' || isCollapseLabel(getLabel(el))) {
        hide(el);
      } else {
        clickOnce(el, now);
      }
    }

    // その他の折りたたみボタンも従来どおり隠す
    for (const el of root.querySelectorAll(COLLAPSE_CANDIDATES)) {
      if (el.getAttribute(HIDDEN_ATTR) === 'true') continue;
      if (isCollapseLabel(getLabel(el))) hide(el);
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

    // aria-expanded の変化（属性変更）は observer で拾わないので定期実行で補う
    setInterval(run, 1500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObservers, { once: true });
  } else {
    startObservers();
  }
  window.addEventListener('load', run, { once: true });
})();
