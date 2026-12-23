import { config } from "dotenv";
import { Client } from "pg";

config();

if (!process.env.DATABASE_URL) throw new Error("缺少 DATABASE_URL");

const client = new Client({ connectionString: process.env.DATABASE_URL });

async function main() {
  try {
    await client.connect();
    await client.query("BEGIN");
    try {
      await client.query(`
        DROP TABLE IF EXISTS public."WorkItemFormatOption";
        DROP TABLE IF EXISTS public."WorkItemCategoryOrSceneOption";
        ALTER TABLE public."WorkItem" DROP COLUMN IF EXISTS specification;
        DELETE FROM public."SelectOption"
        WHERE field IN ('briefWorkItem.format', 'briefWorkItem.categoryOrScene');
      `);
      await client.query("COMMIT");
      console.log("已移除需求工作项的格式、类别/场景、规格及专用选项");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
