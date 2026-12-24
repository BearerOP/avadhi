import { createClient } from "redis";
import dotenv from 'dotenv';
dotenv.config();

  
export const client = createClient({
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

export async function xReadGroup(consumerGroup: string, workerId: string): Promise<MessageType[] | undefined> {
  const res = await client.xReadGroup(
    consumerGroup, workerId, {
      key: STREAM_NAME,
      id: '>'
    }, {
      COUNT: 50
    }
  );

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
