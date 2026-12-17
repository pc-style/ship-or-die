import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval(
  "Expire public lookups",
  { minutes: 2 },
  internal.profiles.cleanup,
);
crons.interval("Verify active runs", { minutes: 1 }, internal.sync.poll);
crons.interval("Index existing runs", { minutes: 10 }, internal.runs.indexRuns);
crons.interval(
  "Judge startup releases",
  { minutes: 30 },
  internal.sync.releases,
);
export default crons;
