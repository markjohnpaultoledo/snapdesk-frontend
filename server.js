Promise.all([import("./server/bootstrap.mjs"), import("./server/configuration.mjs")]).then(async ([{ createApp }, { loadEnvironment }]) => {
  const port = process.env.PORT || 8080;
  const env = await loadEnvironment(process.env);
  createApp(env).listen(port, () => console.log(`SnapDesk server listening on port ${port}`));
}).catch((error) => {
  console.error("Server startup failed:", error.message);
  process.exitCode = 1;
});
