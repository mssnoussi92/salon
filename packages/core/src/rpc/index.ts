// @salon/core/rpc: the worker RPC (CORE-02; ADR-0008 §3, ADR-0017; 03 §3.4.3). A typed client
// and server over any MessagePort-like port, and the DataClient served through them.
// The in-process channel (in-process.ts) is for tests only (07 §4.2), so it is not exported here:
// production code can't reach it, and core's unit tests import it by its path.
export {
  RPC_VERSION,
  type RpcApi,
  type RpcMessageEvent,
  type RpcMethod,
  type RpcMethods,
  type RpcPort,
  type SignalSlot,
} from './protocol.ts';
export { createRpcClient, type RpcClient, type RpcClientOptions } from './client.ts';
export { createRpcServer, type RpcServer, type RpcServerOptions } from './server.ts';
export {
  connectDataClient,
  serveDataClient,
  type DataClientServer,
  type RemoteDataClient,
} from './data-client.ts';
