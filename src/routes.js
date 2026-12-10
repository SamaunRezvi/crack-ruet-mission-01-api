const { readBody } = require("../app");
const { decide } = require("./decide");

const routes = {
  "POST /decide": async (req) => decide(await readBody(req)),
};

module.exports = { routes };
