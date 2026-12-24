import { createClient } from "redis";
import dotenv from 'dotenv';
dotenv.config();

// One address in REDIS_URL, or the host, port, user and password on their own.
export const client = process.env.REDIS_URL
  ? createClient({ url: process.env.REDIS_URL })
  : createClient({
      username: process.env.REDIS_USERNAME || '',
      password: process.env.REDIS_PASSWORD || '',
      socket: {
        host: process.env.REDIS_HOST || '',
        port: parseInt(process.env.REDIS_PORT || '6379')
      }
    });

client.on("error", (err) => console.log("Redis Client Error", err));
await client.connect();

type WebsiteEvent = { url: string, id: string }
type MessageType = {
  id: string,
  message: {
    url: string,
    id: string
  }
}

const STREAM_NAME = "avadhi:website";

async function xAdd({ url, id }: WebsiteEvent) {
  try {
    console.log('xAdd',{ url, id });
    
    console.log(`Adding to stream: url=${url}, id=${id}`);
    const entryId = await client.xAdd(STREAM_NAME, '*', { url, id });
    console.log(`Added entry ID: ${entryId}`);
  } catch (err) {
    console.error(`Error adding to stream:`, err);
    throw err;
  }
}

export async function xAddBulk(websites: WebsiteEvent[]) {
  await Promise.all(
    // @ts-ignore
    ( () => {
      console.log('xAddBulk',websites);
      return websites.map(website => xAdd({
        url: website.url,
        id: website.id,
      }))
    })()
  );
}

// Empties the stream but keeps its consumer groups. Deleting the key would drop
// the groups too, and every worker's XREADGROUP would then fail with NOGROUP.
export async function xClear() {
  await client.xTrim(STREAM_NAME, 'MAXLEN', 0);
}

// Creates the stream and the consumer group when either is missing. A Redis
// that keeps nothing on disk loses both on every restart, so a read that finds
// the group gone calls this before the next try.
export async function ensureGroup(consumerGroup: string) {
  try {
    await client.xGroupCreate(STREAM_NAME, consumerGroup, '0', { MKSTREAM: true });
    console.log(`Created consumer group ${consumerGroup} on ${STREAM_NAME}`);
  } catch (err: any) {
    if (!String(err?.message).includes('BUSYGROUP')) throw err;
  }
}

export async function xReadGroup(consumerGroup: string, workerId: string): Promise<MessageType[] | undefined> {
  let res;
  try {
    res = await client.xReadGroup(
      consumerGroup, workerId, {
        key: STREAM_NAME,
        id: '>'
      }, {
        COUNT: 50
      }
    );
  } catch (err: any) {
    if (!String(err?.message).includes('NOGROUP')) throw err;
    await ensureGroup(consumerGroup);
    return undefined;
  }

  // @ts-ignore
  let messages: MessageType[] | undefined = res?.[0]?.messages;
  return messages;
}

async function xAck(consumerGroup: string, eventId: string) {
  await client.xAck(STREAM_NAME, consumerGroup, eventId)
}

export async function xAckBulk(consumerGroup: string, eventIds: string[]) {
  await Promise.all(eventIds.map(eventId => xAck(consumerGroup, eventId)));
}
