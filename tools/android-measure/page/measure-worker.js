// AND-00 (never merged): row 8. Can a worker of the page read the app's own answers (ADR-0021 §3)?
'use strict';

const read = async (url) => {
  const answer = await fetch('/native/', { headers: { 'X-Salon-Url': url } });
  const body = await answer.arrayBuffer();
  return {
    status: answer.status,
    real: answer.headers.get('X-Salon-Status'),
    final: answer.headers.get('X-Salon-Final-Url') !== null,
    retry: answer.headers.get('X-Salon-Retry-After'),
    bytes: body.byteLength,
  };
};

/** True when the page's address can't be reached through someone else's redirect (ADR-0021 §2). */
const refused = async (url) => {
  try {
    await fetch(url, { mode: 'no-cors' });
    return false;
  } catch {
    return true;
  }
};

self.onmessage = async ({ data: { mock } }) => {
  const result = {};
  try {
    result.big = await read(`${mock}/big`);
    result.missing = await read(`${mock}/missing`);
  } catch (error) {
    result.error = String(error);
  }
  result.redirectRefused = await refused(`${mock}/to-app`);
  result.ownFile = (await fetch('/measure.css')).ok;
  self.postMessage(result);
};
