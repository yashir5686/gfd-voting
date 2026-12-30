import { createApp } from '../server/app.js';

const { app } = createApp({ mode: 'serverless' });

export default app;
