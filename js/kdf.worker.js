// Runs scrypt off the main thread so the UI stays responsive on slow phones.
import { scrypt } from './scrypt.js';

self.onmessage = async (e) => {
  const { pass, salt, N, r, p, dkLen } = e.data;
  try {
    const out = await scrypt(pass, salt, N, r, p, dkLen, (f) => self.postMessage({ progress: f }));
    self.postMessage({ done: out }, [out.buffer]);
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) });
  }
};
