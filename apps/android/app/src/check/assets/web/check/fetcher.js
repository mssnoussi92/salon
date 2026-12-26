// For the emulator's tests, in "Salon check" only: a worker that asks /native/, as the data worker does.
self.onmessage = async ({ data }) => {
  const answer = await fetch('/native/', { headers: data });
  const body = await answer.text().catch(() => 'broken');
  const of = (name) => answer.headers.get(name);
  self.postMessage(
    [of('X-Salon-Status'), of('X-Salon-Failure'), of('Content-Type'), body.length].join(' '),
  );
};
