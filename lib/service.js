// One service instance per warm function instance, so its cache is reused.
import { createWeatherService } from './weather-service.js';

export const service = createWeatherService();
