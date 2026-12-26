// For the emulator's tests, in "Salon check" only: a worker that fails out loud with what it is given.
self.onmessage = async ({ data }) => {
  console.error(`worker: ${data}`);
  let heard = 'an answer';
  try {
    await fetch(data);
  } catch {
    heard = 'refused';
  }
  self.postMessage(heard);
  throw new Error(`worker: ${data}`);
};
