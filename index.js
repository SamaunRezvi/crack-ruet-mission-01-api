const { createServer } = require("./app");
const { routes } = require("./src/routes");

const port = Number(process.env.PORT) || 3000;
const server = createServer({ routes });

server.listen(port, "0.0.0.0", () => {
  console.log(`listening on ${port}`);
});

// Let in-flight requests finish when the host redeploys
process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10_000).unref();
});

process.on("unhandledRejection", (reason) => {
  console.error("unhandled rejection", reason);
});

process.on("uncaughtException", (err) => {
  console.error("uncaught exception", err);
  process.exit(1);
});
