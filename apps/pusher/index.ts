import { prismaClient } from "store/client";
import { xAddBulk } from "redis-be/client";
import { createClient } from "redis";

const redisClient = createClient({
  url: process.env.REDIS_URL || "redis://localhost:6379"
});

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
    await redisClient.connect();
    const streamExists = await redisClient.exists('avadhi:website');
    if (streamExists) {
      console.log('Clearing old website stream data...');
      await redisClient.del('avadhi:website');
      console.log('Old stream data cleared.');
    }
    await redisClient.disconnect();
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
