/** Worker used by the kit gallery to show useWorker: counts primes below n with a sieve. */
import { serveWorker } from './kit/workerHost';

serveWorker<{ n: number }, { primes: number }>(({ n }) => {
  const sieve = new Uint8Array(n + 1);
  let primes = 0;
  for (let i = 2; i <= n; i++) {
    if (sieve[i]) continue;
    primes++;
    for (let j = i * i; j <= n; j += i) sieve[j] = 1;
  }
  return { primes };
});
