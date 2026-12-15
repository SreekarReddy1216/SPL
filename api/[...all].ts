import { handleVercelApiRequest } from '../server/vercelApp';

export default async function handler(req: any, res: any): Promise<void> {
  await handleVercelApiRequest(req, res);
}
