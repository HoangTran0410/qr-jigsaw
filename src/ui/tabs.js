import { $ } from './state.js';

// Ở màn hình hẹp, hai khu vực được xếp thành tab để khỏi phải cuộn dài.
// Ở màn hình rộng, media query trong CSS bỏ qua thuộc tính này và hiện cả hai.
export function showPane(name) {
  document.body.dataset.pane = name;
  for (const b of document.querySelectorAll('.tabbar button'))
    b.setAttribute('aria-selected', String(b.dataset.pane === name));
}

export function initTabs() {
  for (const b of document.querySelectorAll('.tabbar button'))
    b.addEventListener('click', () => showPane(b.dataset.pane));
  showPane('solve');
}
