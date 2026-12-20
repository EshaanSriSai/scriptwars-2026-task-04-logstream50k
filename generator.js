// Deterministic mock log generator producing 50,000 initial logs + 25 live logs/sec
window.LogGenerator = (function () {
  const LEVELS = ["INFO", "INFO", "INFO", "DEBUG", "DEBUG", "WARN", "ERROR"];
  const SERVICES = ["auth-api", "gateway", "db-pool", "worker-01", "cache-redis", "billing"];
  const MESSAGES = [
    "Request completed successfully in 14ms",
    "Cache miss for session key; hydrating from replica",
    "High latency detected on downstream upstream node",
    "Connection reset by peer during TLS handshake",
    "Scheduled batch cleanup removed 128 expired tokens",
    "Rate limit threshold reached (95%) for tenant #402",
    "JWT signature verified for incoming request",
    "Query planner chose sequential scan on events table",
    "Unhandled promise rejection caught by supervisor",
    "Heartbeat acknowledged by cluster coordinator"
  ];

  let nextId = 1;

  function formatTime(date) {
    const h = String(date.getHours()).padStart(2, "0");
    const m = String(date.getMinutes()).padStart(2, "0");
    const s = String(date.getSeconds()).padStart(2, "0");
    const ms = String(date.getMilliseconds()).padStart(3, "0");
    return `${h}:${m}:${s}.${ms}`;
  }

  function createLog(timestampMs) {
    const id = nextId++;
    const level = LEVELS[Math.floor(Math.random() * LEVELS.length)];
    const service = SERVICES[Math.floor(Math.random() * SERVICES.length)];
    const message = MESSAGES[Math.floor(Math.random() * MESSAGES.length)];
    return {
      id,
      time: formatTime(new Date(timestampMs)),
      level,
      service,
      message,
      // Precomputed lowercase text for fast keyword search
      searchText: `${id} ${level} ${service} ${message}`.toLowerCase()
    };
  }

  function generateInitial(count = 50000) {
    const logs = new Array(count);
    const start = Date.now() - count * 40;
    for (let i = 0; i < count; i += 1) {
      logs[i] = createLog(start + i * 40);
    }
    return logs;
  }

  function startStream(onBatch, logsPerSecond = 25) {
    const intervalMs = 1000 / logsPerSecond; // 40ms per log
    return setInterval(() => {
      onBatch([createLog(Date.now())]);
    }, intervalMs);
  }

  return { generateInitial, startStream };
})();
