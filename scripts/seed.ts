/** Load or clear the fictional demo data. Run: npm run seed   (wipe it again: npm run seed -- --clear) */
import "dotenv/config";

async function main() {
  const { seedDemo } = await import("../src/lib/seed");
  console.log(await seedDemo(process.env.SUPERADMIN_EMAIL || "admin@example.com", { clear: process.argv.includes("--clear") }));
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
