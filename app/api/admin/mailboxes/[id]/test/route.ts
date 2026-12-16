import { NextResponse } from "next/server"
import { adminById } from "@/lib/route"
import { testMailbox } from "@/lib/mailboxes"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/** Log in to SMTP and IMAP without sending anything. */
export const POST = adminById("mailbox-test", async (id) => NextResponse.json(await testMailbox(id)))
