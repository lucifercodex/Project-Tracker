'use strict';

const cluster = require('cluster');
const os = require('os');

const DEFAULT_WORKERS = Math.max(1, Math.min(Number(process.env.WEB_CONCURRENCY) || (os.availableParallelism ? os.availableParallelism() : os.cpus().length) || 2, 8));
const WORKER_RESTART_DELAY_MS = 1000;

if (cluster.isPrimary) {
  let shuttingDown = false;
  const workerCount = process.env.NODE_ENV === 'test' ? 1 : DEFAULT_WORKERS;
  console.log(`[Cluster] Primary PID ${process.pid} spawning ${workerCount} FiberOps worker(s)`);

  for (let i = 0; i < workerCount; i += 1) {
    cluster.fork({ FIBEROPS_WORKER_INDEX: String(i) });
  }

  cluster.on('exit', (worker, code, signal) => {
    if (shuttingDown) return;
    console.error(`[Cluster] Worker ${worker.process.pid} exited (code=${code}, signal=${signal}); restarting in ${WORKER_RESTART_DELAY_MS}ms`);
    setTimeout(() => {
      if (!shuttingDown) cluster.fork();
    }, WORKER_RESTART_DELAY_MS).unref();
  });

  const shutdownCluster = signal => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Cluster] Received ${signal}, draining workers...`);
    for (const worker of Object.values(cluster.workers)) {
      if (worker) worker.kill('SIGTERM');
    }
    setTimeout(() => process.exit(0), 10000).unref();
  };

  process.on('SIGTERM', () => shutdownCluster('SIGTERM'));
  process.on('SIGINT', () => shutdownCluster('SIGINT'));
} else {
  const { startServer } = require('./server');
  startServer().catch(error => {
    console.error('[Cluster] Worker failed to boot:', error);
    process.exit(1);
  });
}
