// Server-Sent Events helper: live views without polling.
export function openStream(req, res) {
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no", // disable proxy buffering (nginx)
  });
  res.flushHeaders?.();
  res.write("retry: 3000\n\n");
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 15_000);
  const cleanups = [() => clearInterval(heartbeat)];
  req.on("close", () => cleanups.forEach((fn) => fn()));
  return {
    send(event, data) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    onClose(fn) {
      cleanups.push(fn);
    },
  };
}

// Coalesce bursts (progress lines arrive many times a second) to <= 1 send per
// `ms`, always delivering the latest value.
export function throttle(fn, ms = 250) {
  let timer = null;
  let pending = null;
  return (value) => {
    pending = value;
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      fn(pending);
    }, ms);
  };
}
