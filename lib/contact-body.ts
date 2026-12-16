/** Request body for creating or editing a contact (admin and public API). */
import { z } from "zod"

export const ContactBody = z.object({
  email: z.string().trim().max(254),
  first_name: z.string().max(100).optional(),
  last_name: z.string().max(100).optional(),
  company: z.string().max(200).optional(),
  title: z.string().max(200).optional(),
  website: z.string().max(300).optional(),
  timezone: z.string().max(64).nullish(),
  country: z.string().max(80).optional(),
  tags: z.array(z.string().max(40)).max(30).optional(),
  fields: z.record(z.string(), z.string().max(500)).optional(),
  stage: z.string().max(40).optional(),
})
