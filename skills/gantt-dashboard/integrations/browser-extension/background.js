async function openWall(tab) {
  if (chrome.sidePanel && chrome.sidePanel.open) {
    try { await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }); } catch {}
    if (tab?.id != null) await chrome.sidePanel.open({ tabId: tab.id });
  }
}
chrome.action.onClicked.addListener((tab) => { openWall(tab); });
if (chrome.commands?.onCommand) chrome.commands.onCommand.addListener((command, tab) => { if (command === 'open-wall') openWall(tab); });
