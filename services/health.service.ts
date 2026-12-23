import { api } from "@/services/api-client";

export interface HealthStatus {
  status: "ok";
  uptime: number;
  timestamp: string;
}

export const healthService = {
  check: () => api.get<HealthStatus>("/health"),
};
