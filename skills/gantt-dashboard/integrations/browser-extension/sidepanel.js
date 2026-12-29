const frame = document.getElementById('wall');
const offline = document.getElementById('offline');
async function check() {
  try {
    const response = await fetch('http://127.0.0.1:4317/api/health', { cache: 'no-store' });
    if (!response.ok) throw new Error('offline');
    frame.hidden = false; offline.hidden = true;
  } catch {
    frame.hidden = true; offline.hidden = false;
  }
}
check();
setInterval(check, 5000);
