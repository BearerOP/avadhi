const WORKER_ID = Bun.env.WORKER_ID!
const REGION_ID = Bun.env.REGION_ID!
const API_BASE_URL = Bun.env.API_BASE_URL || "http://localhost:8000"

import { xAckBulk, xReadGroup } from "redis-be/client";
import { prismaClient } from "store/client";
import axios from "axios";

// Interface for down alert data that matches the API notification endpoint
interface DownAlertData { 
  error: string;
  currentStatus: string;
  statusCode: number;
  statusText: string;
  region: string;
  website: string;
  detectedAt: string;
  serviceName: string;
  checkName: string;
  targetUrl: string;
  environment: string;
  incidentId: string;
  userEmail?: string;
  userId?: string;
  userName?: string;
}

// Function to send down alert notification
async function sendDownAlert(alertData: DownAlertData) {
  try {
    const response = await axios.post(`${API_BASE_URL}/api/v1/notify/email`, alertData, {
      timeout: 5000 // 5 second timeout to avoid blocking worker
    });
    
    console.log('Down alert sent successfully:', response.status);
    return response.data;
  } catch (error: any) {
    console.error('Failed to send down alert:', error.message);
    // Don't throw error to avoid breaking worker flow
    return null;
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
        const response = await xReadGroup(REGION_ID, WORKER_ID);

        if (!response) {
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
        
        let promises = response.map(({message}:any) => fetchWebsite(message.url, message.id))
        await Promise.all(promises);
        console.log(`Processed ${promises.length} websites`);

        xAckBulk(REGION_ID, response.map(({id}:any) => id));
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
      axios.get(url)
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
      // console.log(url,websiteId,'url and websiteId in fetchWebsite in worker 1');

              resolve()
          })
          .catch(async (error: any) => {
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

              // Get website details and user email for alert
              const website = await prismaClient.website.findUnique({
                where: { id: websiteId },
                select: { 
                  name: true, 
                  url: true,
                  user: {
                    select: {
                      email: true,
                      id: true,
                      name: true,
                    }
                  }
                }
              });

              // Prepare down alert data
              if (website) {
                const userEmail = website.user?.email;
                console.log(`Preparing down alert for ${website.name} (${website.url})`);
                console.log(`User email: ${userEmail || 'Not found - will use fallback'}`);
                
                const alertData: DownAlertData = {
                  error: errorMessage,
                  currentStatus: "DOWN",
                  statusCode: statusCode,
                  statusText: statusText,
                  region: REGION_ID,
                  website: website.url,
                  detectedAt: new Date().toISOString(),
                  serviceName: website.name,
                  checkName: "HTTP Health Check",
                  targetUrl: website.url,
                  environment: Bun.env.NODE_ENV || "development",
                  incidentId: `incident-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
                  userEmail: userEmail
                };

                // Send down alert (non-blocking)
                sendDownAlert(alertData).catch((alertError: any) => {
                  console.error('Alert sending failed:', alertError.message);
                });
              }

              resolve()
          })
    } catch (error: any) {
      // console.log(error.response,'Error in fetchWebsite in worker 2');
      console.error("Error in fetchWebsite:", error);
      
      // Try to send alert for unexpected errors too
      try {
        const website = await prismaClient.website.findUnique({
          where: { id: websiteId },
          select: { 
            name: true, 
            url: true,
            user: {
              select: {
                email: true
              }
            }
          }
        });

        if (website) {
          const alertData: DownAlertData = {
            error: error.message || "Unexpected error during health check",
            currentStatus: "DOWN", 
            statusCode: 500,
            statusText: "Internal Server Error",
            region: REGION_ID,
            website: website.url,
            detectedAt: new Date().toISOString(),
            serviceName: website.name,
            checkName: "HTTP Health Check",
            targetUrl: website.url,
            environment: Bun.env.NODE_ENV || "development",
            incidentId: `incident-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
            userEmail: website.user?.email
          };

          sendDownAlert(alertData).catch((alertError: any) => {
            console.error('Alert sending failed:', alertError.message);
          });
        }
      } catch (alertError: any) {
        console.error('Failed to prepare alert for unexpected error:', alertError.message);
      }
      
      reject(error);
    }
  })
}

main();