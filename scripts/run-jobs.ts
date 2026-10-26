// Runs scheduled reminders once. Use from cron/Task Scheduler when not using the /api/cron endpoint:
//   npm run jobs
import "dotenv/config";
import { db } from "@/server/db";
import { runScheduledNotifications } from "@/server/notifications";

runScheduledNotifications()
  .then((r) => console.log(`Scheduled jobs done: ${r.created} reminder(s) created.`))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db().end());
