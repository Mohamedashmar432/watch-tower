/**
 * Quick Azure SQL MI connection diagnostic
 * Run: node sql-diag.mjs
 * Edit HOST, PORT, USER, PASS, DB below before running
 */
import mssql from "mssql";
import net from "net";
import dns from "dns/promises";

const HOST = "free-sql-mi-1908360.public.2345f2481a07.database.windows.net";
const PORT = 3342;
const USER = "Ashmar";
const PASS = "5Tb~3}s7Vp}97r33MsQ^qD";
const DB   = "msdb";

async function run() {
  console.log("=== Azure SQL MI Connection Diagnostic ===\n");

  // 1. DNS resolution
  console.log(`[1] Resolving DNS: ${HOST}`);
  try {
    const addrs = await dns.resolve4(HOST);
    console.log(`    ✓ Resolved to: ${addrs.join(", ")}\n`);
  } catch (e) {
    console.error(`    ✗ DNS FAILED: ${e.message}`);
    console.error("    → The hostname is wrong or not publicly resolvable.");
    console.error("    → Check: does the hostname include '.public.' in it?\n");
    process.exit(1);
  }

  // 2. Raw TCP reachability
  console.log(`[2] TCP connect to ${HOST}:${PORT}`);
  await new Promise((resolve) => {
    const sock = net.createConnection({ host: HOST, port: PORT, timeout: 8000 });
    sock.on("connect", () => {
      console.log(`    ✓ TCP port ${PORT} is open\n`);
      sock.destroy();
      resolve();
    });
    sock.on("timeout", () => {
      console.error(`    ✗ TCP TIMEOUT — port ${PORT} is blocked or not listening`);
      console.error("    → Check Azure NSG: allow inbound TCP 3342");
      console.error("    → Check MI public endpoint is enabled in Azure Portal\n");
      sock.destroy();
      resolve();
    });
    sock.on("error", (e) => {
      console.error(`    ✗ TCP ERROR: ${e.message}`);
      console.error("    → Port is closed or NSG is blocking it\n");
      resolve();
    });
  });

  // 3. mssql connection attempt
  console.log(`[3] mssql connect  user=${USER}  db=${DB}`);
  const config = {
    server: HOST,
    port: PORT,
    database: DB,
    user: USER,
    password: PASS,
    options: {
      encrypt: true,
      trustServerCertificate: true,
      connectTimeout: 15000,
      requestTimeout: 15000,
    },
  };
  try {
    const pool = new mssql.ConnectionPool(config);
    await pool.connect();
    const r = await pool.request().query("SELECT @@VERSION AS ver");
    console.log(`    ✓ Connected! SQL Server version:\n    ${r.recordset[0].ver.split("\n")[0]}\n`);
    pool.close();
  } catch (e) {
    console.error(`    ✗ mssql FAILED: ${e.message}`);
    console.error(`    Error code: ${e.code || e.name || "(none)"}\n`);
  }

  // 4. msdb SQL Agent job check
  console.log(`[4] Query msdb.dbo.sysjobs (SQL Agent)`);
  try {
    const pool = new mssql.ConnectionPool(config);
    await pool.connect();
    const r = await pool.request().query("SELECT COUNT(*) AS cnt FROM msdb.dbo.sysjobs");
    console.log(`    ✓ Found ${r.recordset[0].cnt} SQL Agent job(s)\n`);
    pool.close();
  } catch (e) {
    console.error(`    ✗ sysjobs query FAILED: ${e.message}`);
    console.error("    → Login may lack SQLAgentReaderRole in msdb\n");
  }

  console.log("=== Done ===");
}

run().catch(console.error);
