// The GPUI worker serializes commands. A command can request a Rust operation
// while the application waits for its final reply. Standalone CLI uses local code.
type Host = (op:string,args:unknown)=>Promise<unknown>;
export let nativeHost: Host | undefined;
export function bindHost(host: Host) { nativeHost = host; }
