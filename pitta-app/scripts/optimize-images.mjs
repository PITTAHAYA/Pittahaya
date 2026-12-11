// Converts delivered PNG/JPG images in public/media to sized WebP and moves the
// full-size sources to media-originals/ so they never ship in the build.
import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const media = path.join(root, 'public/media')
const originals = path.join(root, 'media-originals')

const jobs = [
  { dir: 'planets', size: { width: 3072, height: 1536, fit: 'fill' }, quality: 90 },
  { dir: 'avatars', size: { width: 512, height: 512, fit: 'cover' } },
  { dir: '.', only: /^lens-dirt\.(png|jpe?g)$/, size: { width: 2560, height: 1440, fit: 'cover' } },
]

for (const job of jobs) {
  const dir = path.join(media, job.dir)
  for (const name of fs.readdirSync(dir)) {
    if (!/\.(png|jpe?g)$/i.test(name) || (job.only && !job.only.test(name))) continue
    const src = path.join(dir, name)
    const out = src.replace(/\.(png|jpe?g)$/i, '.webp')
    await sharp(src).resize(job.size).webp({ quality: job.quality ?? 82 }).toFile(out)
    const dest = path.join(originals, job.dir, name)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.renameSync(src, dest)
    console.log(`image  ${path.relative(media, out)}  ${(fs.statSync(out).size / 1024).toFixed(0)} KB`)
  }
}
