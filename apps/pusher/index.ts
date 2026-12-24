import { prismaClient } from "store/client";
import { xAddBulk, xClear } from "redis-be/client";

async function main() {
  const websites = await prismaClient.website.findMany({
    select: {
      url: true,
      id: true,
    },
  });

  console.log(`Fetched ${websites.length} websites from DB.`);

  // Clear old stream data to prevent stale IDs
  try {
    await xClear();
    console.log('Old stream data cleared.');
  } catch (error) {
    console.error('Error clearing stream:', error);
  }

  await xAddBulk(websites);
  console.log('Added all websites to Redis stream.');
}

// // Run once now
main().catch(console.error);

setInterval(() => {
  main().catch(console.error);
}, 5 * 60 * 1000); // Every 5 minutes
