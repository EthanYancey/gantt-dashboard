// ==UserScript==
// @name         Gantt Dashboard Progress Wall
// @namespace    https://github.com/EthanYancey/gantt-dashboard
// @version      4.0.3
// @description  Open the loopback Gantt Dashboard progress wall in a floating panel on a web agent session.
// @match        http://*/*
// @match        https://*/*
// @grant        none
// ==/UserScript==
(function () {
  if (document.getElementById('gantt-wall-userscript-root')) return;
  const root = document.createElement('div');
  root.id = 'gantt-wall-userscript-root';
  root.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;font:13px system-ui';
  const panel = document.createElement('div');
  panel.style.cssText = 'display:none;position:absolute;right:0;bottom:52px;width:min(560px,calc(100vw - 32px));height:min(720px,calc(100vh - 100px));background:#eaf1f3;border:1px solid rgba(24,38,46,.16);border-radius:18px;overflow:hidden;box-shadow:0 20px 54px rgba(24,37,44,.28)';
  const frame = document.createElement('iframe');
  frame.title = 'Gantt Dashboard 进展墙'; frame.src = 'http://127.0.0.1:4317/wall'; frame.style.cssText = 'width:100%;height:100%;border:0';
  panel.append(frame);
  const button = document.createElement('button');
  button.type = 'button'; button.textContent = '进展墙'; button.title = '打开/收起本地进展墙';
  button.style.cssText = 'height:38px;padding:0 15px;border:0;border-radius:999px;background:#3157ff;color:#fff;font-weight:700;box-shadow:0 8px 22px rgba(49,87,255,.34);cursor:pointer';
  button.addEventListener('click', () => { panel.style.display = panel.style.display === 'block' ? 'none' : 'block'; });
  root.append(panel, button); document.documentElement.append(root);
})();
