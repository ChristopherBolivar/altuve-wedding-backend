import { createClient } from 'npm:@supabase/supabase-js@2'
import { createHandler } from './handler.mjs'
import { sanitizeStory } from './story.ts'
import { invitationCodes } from './codes.mjs'
import { renderGuestPdf } from './guest-pdf.mjs'

const url = Deno.env.get('SUPABASE_URL')!
const options = { auth: { persistSession: false, autoRefreshToken: false } }
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, options)
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
const allowedOrigins = (Deno.env.get('WEDDING_ALLOWED_ORIGINS') ?? '').split(',').map((item) => item.trim()).filter(Boolean)

const guestOrigins = (Deno.env.get('WEDDING_GUEST_ORIGINS') ?? '').split(',').map((item) => item.trim()).filter(Boolean)
const codes = invitationCodes(Deno.env.get('WEDDING_INVITATION_KEY'))
Deno.serve(createHandler({ db, url, anonKey, allowedOrigins, guestOrigins, sanitizeStory, codes, renderGuestPdf }))
