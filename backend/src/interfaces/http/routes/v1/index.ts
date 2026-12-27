import { Router } from 'express';
import { createHealthRouter } from './health.routes';

export const v1Router = Router();

v1Router.use('/health', createHealthRouter());
