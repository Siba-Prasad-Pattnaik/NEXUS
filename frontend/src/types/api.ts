export interface User {
  id: string;
  email: string;
  name?: string;
  full_name?: string;
  avatar_url?: string | null;
  role?: string;
  timezone?: string;
  [key: string]: unknown;
}
