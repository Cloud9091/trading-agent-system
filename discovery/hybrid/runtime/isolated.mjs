// Installed before any application module. Replay has no credentials or child-process permission.

import { syncBuiltinESMExports } from "node:module";
import net from "node:net";

if (!["coverage", "online"].includes(process.env.DISCOVERY_LAB)) {
  const offline = () => {
    throw Error("offline replay");
  };
  globalThis.fetch = offline;
  net.Socket.prototype.connect = offline;
  syncBuiltinESMExports();
}
