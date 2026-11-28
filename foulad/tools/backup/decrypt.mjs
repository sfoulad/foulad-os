#!/usr/bin/env node
// Decrypts a Foulad OS backup (FOSB1 / AES-256-GCM) into a pg_dump custom-format file.
//   BACKUP_ENCRYPTION_KEY=<base64> node decrypt.mjs foulad-os-YYYYMMDDTHHMMSSZ.dump.enc out.dump
import fs from "node:fs"
import crypto from "node:crypto"
const [, , input, output] = process.argv
if (!input || !output || !process.env.BACKUP_ENCRYPTION_KEY) {
  console.error("usage: BACKUP_ENCRYPTION_KEY=... node decrypt.mjs <in.dump.enc> <out.dump>")
  process.exit(2)
}
const file = fs.readFileSync(input)
if (file.subarray(0, 5).toString() !== "FOSB1") throw new Error("Not a Foulad OS backup")
const d = crypto.createDecipheriv("aes-256-gcm", Buffer.from(process.env.BACKUP_ENCRYPTION_KEY, "base64"), file.subarray(5, 17))
d.setAuthTag(file.subarray(file.length - 16))
fs.writeFileSync(output, Buffer.concat([d.update(file.subarray(17, file.length - 16)), d.final()]), { mode: 0o600 })
console.log(`decrypted ${input} -> ${output} (integrity verified by GCM tag)`)
