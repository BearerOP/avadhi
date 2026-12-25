const WORKER_ID = Bun.env.WORKER_ID!
const REGION_ID = Bun.env.REGION_ID!
const API_BASE_URL = Bun.env.API_BASE_URL || `http://localhost:${Bun.env.PORT || 8000}`
// Shared with the API, which refuses alert requests that do not carry it.
const NOTIFY_SECRET = Bun.env.NOTIFY_SECRET || ""
// How long one check may take before the site counts as down.
const CHECK_TIMEOUT_MS = 20_000
// How long to wait before asking Redis again when nothing is queued.
const IDLE_WAIT_MS = 2_000

import { xAckBulk, xReadGroup } from "redis-be/client";
import { prismaClient } from "store/client";
import axios from "axios";

// Tells the API what a check found. The API keeps the incidents and sends the
// alerts; nothing here waits on it, and a failure must not stop the checks.
async function reportCheck(report: { websiteId: string; event: "down" | "up"; cause?: string; statusCode?: number }) {
  try {
    await axios.post(`${API_BASE_URL}/api/v1/incident/report`, report, {
      // It can outlast a slow mail server.
      timeout: 45_000,
      headers: { 'x-notify-secret': NOTIFY_SECRET }
    });
  } catch (error: any) {
    console.error('Reporting a check failed:', error.message);
  }
}

if (!REGION_ID) {
    throw new Error("Region not provided");
}

if (!WORKER_ID) {
    throw new Error("Region not provided");
}

async function main() {
    while(1) {
      try {
        // A read that finds no consumer group creates it and returns nothing.
        const response = await xReadGroup(REGION_ID, WORKER_ID);

        if (!response || response.length === 0) {
            // Nothing queued. Wait, so an empty stream is not polled flat out.
            await Bun.sleep(IDLE_WAIT_MS);
            continue;
        }

        // Enhanced debugging for message tracing
        console.log('=== REDIS STREAM MESSAGES ===');
        console.log(`Received ${response.length} messages from Redis stream`);
        response.forEach(({message, id}:any, index:any) => {
          console.log(`Message ${index + 1}:`);
          console.log(`  Stream Entry ID: ${id}`);
          console.log(`  Website ID: ${message.id}`);
          console.log(`  Website URL: ${message.url}`);
          console.log(`  ID Type: ${typeof message.id}`);
          console.log(`  ID Length: ${message.id?.length || 'undefined'}`);
          console.log('  ---');
        });
        
        // One failed check must not stop the others, so wait for all of them.
        const results = await Promise.allSettled(
          response.map(({message}:any) => fetchWebsite(message.url, message.id))
        );
        const failed = results.filter((result) => result.status === "rejected").length;
        console.log(`Processed ${results.length} websites${failed ? `, ${failed} failed` : ""}`);

        await xAckBulk(REGION_ID, response.map(({id}:any) => id));
      } catch (error) {
        // Redis or the database was unreachable. Keep the worker alive and
        // try again; the pusher queues every website again within minutes.
        console.error("Worker loop error:", error);
        await Bun.sleep(5_000);
      }
    }
}


async function ensureRegionExists(regionId: string) {
  try {
    const existingRegion = await prismaClient.region.findUnique({
      where: { id: regionId },
    });

    if (!existingRegion) {
      console.log(`Creating region: ${regionId}`);
      await prismaClient.region.create({
        data: {
          id: regionId,
          name: regionId,
        },
      });
    }
  } catch (error: any) {
    // Handle unique constraint violation (region already exists)
    if (error.code === 'P2002' && error.meta?.target?.includes('id')) {
      console.log(`Region ${regionId} already exists, continuing...`);
      return;
    }
    // Re-throw other errors
    throw error;
  }
}

async function fetchWebsite(url: string, websiteId: string) {
  return new Promise<void>(async (resolve, reject) => {
    try {
      // Ensure the region exists before creating website tick
      await ensureRegionExists(REGION_ID);
      console.log(websiteId,'websiteId');
      
      const webExists = await prismaClient.website.findUnique({
        where: {
          id: websiteId
        }
      })
      console.log(webExists,'webExists');
      


      if (!webExists) {
        console.log(`⚠️  Website not found: ${websiteId} (${url}) - Skipping stale Redis entry`);
        resolve()
        return
      }
      
      const startTime = Date.now();
      axios.get(url, { timeout: CHECK_TIMEOUT_MS })
          .then(async (response) => { 
              const endTime = Date.now();
              // console.log(response,'response');

              

              const websiteTick = await prismaClient.websiteTick.create({
                  data: {
                      response_time_ms: endTime - startTime,
                      status: "UP",
                      status_code: response.status,
                      status_text: response.statusText,
                      region_id: REGION_ID,
                      website_id: websiteId
                  }
              })
              console.log(websiteTick,'Tick created in worker');

              // A good check closes an open incident, if there is one.
              const open = await prismaClient.incident.count({ where: { website_id: websiteId, resolvedAt: null } });
              if (open > 0) reportCheck({ websiteId, event: "up" });

              resolve()
          }, async (error: any) => {
              // The request itself failed or timed out: the site is down.
              const endTime = Date.now();
              // console.log('Error in fetchWebsite',error);
              // console.log(error.response,'Error in fetchWebsite in worker 1');

              // Get actual status code and text from error response
              const statusCode = error.response?.status || 500;
              const statusText = error.response?.statusText || "Internal Server Error";
              const errorMessage = error.message || "Unknown error";

              // Create website tick record
              const websiteTick = await prismaClient.websiteTick.create({
                  data: {
                      response_time_ms: endTime - startTime,
                      status: "DOWN",
                      status_code: statusCode,
                      status_text: statusText,
                      region_id: REGION_ID,
                      website_id: websiteId,
                      error_message: errorMessage
                  }
              })
              console.log(websiteTick,'Tick created in worker');
              // console.log(url,websiteId,'url and websiteId in fetchWebsite in worker 1');

              // Every failed check is reported; the API opens an incident only
              // if none is open, alerts its first level and escalates from there.
              reportCheck({ websiteId, event: "down", cause: error.response ? `HTTP ${statusCode}` : errorMessage, statusCode });

              resolve()
          })
          // Saving the result failed (the database, not the site). Hand that to
          // the caller instead of leaving this promise open for ever.
          .catch(reject)
    } catch (error: any) {
      // console.log(error.response,'Error in fetchWebsite in worker 2');
      console.error("Error in fetchWebsite:", error);
      
      // This is our own failure (database or Redis), not the site being down,
      // so no alert goes out.
      reject(error);
    }
  })
}

main();