// For the emulator's tests, in "Salon check" only: hello, before the page is there.
window.early = [];
window.SalonNative.onmessage = ({ data }) => {
  const { type, code } = JSON.parse(data);
  window.early.push(code === undefined ? type : `${type} ${code}`);
};
window.SalonNative.postMessage(
  JSON.stringify({ type: 'hello', id: 1, protocol: { oldest: 1, newest: 1 }, buildId: 'early' }),
);
