// @salon/core/worker: the data worker (CORE-07c; ADR-0008; 03 §3.3). Both ends of it: the main
// thread's `connectDataWorker` and the worker entry's `serveDataWorker`, which runs the data runtime
// (the DataClient inside the worker) behind CORE-02's RPC. The composition roots import it; ui and
// features reach the data through the services (03 §3.1 rule 3).
export {
  connectDataWorker,
  type ConnectDataWorkerOptions,
  type DataWorkerPort,
} from './connect.ts';
export { createDataRuntime, type DataRuntimeDeps } from './runtime.ts';
export { serveDataWorker, type DataWorkerDeps, type DataWorkerScope } from './serve.ts';
