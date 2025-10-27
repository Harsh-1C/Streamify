import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import fs from "node:fs/promises";
import path from "node:path";
import { createWriteStream } from "fs";
import { pipeline } from "stream/promises";
import Ffmpeg from "fluent-ffmpeg";
import { readdir, readFile } from "fs/promises";

const s3Client = new S3Client({
  region: "ap-south-1",
  credentials: {
    accessKeyId: "",
    secretAccessKey: "",
  },
});

// Env

const BUCKET_NAME = process.env.BUCKET_NAME;
const KEY = process.env.KEY;

async function uploadHLSFilesToS3(directoryPath, s3Prefix) {
  const files = await readdir(directoryPath);

  const uploads = files.map(async (file) => {
    const filePath = path.join(directoryPath, file);
    const fileContent = await readFile(filePath);

    const uploadCommand = new PutObjectCommand({
      Bucket: "production.harsh.xyz",
      Key: `${s3Prefix}${file}`,
      Body: fileContent,
    });

    await s3Client.send(uploadCommand);
    console.log(`Uploaded: ${file}`);
  });

  await Promise.all(uploads);
}

async function init() {
  const command = new GetObjectCommand({
    Bucket: process.env.BUCKET_NAME,
    Key: process.env.KEY,
  });

  const result = await s3Client.send(command);
  const originalFilePath = "videos/original-video.mp4";

  // Ensure 'videos' directory exists
  await fs.mkdir("videos", { recursive: true });

  // Stream the video from S3 into local file
  const writeStream = createWriteStream(originalFilePath);
  await pipeline(result.Body, writeStream);

  const originalVideoPath = path.resolve(originalFilePath);
  const outputDir = path.resolve("videos/hls");
  await fs.mkdir(outputDir, { recursive: true });

  return new Promise((resolve, reject) => {
    Ffmpeg(originalVideoPath)
      .videoCodec("libx264")
      .audioCodec("aac")
      .output(path.join(outputDir, "index.m3u8"))
      .outputOptions([
        "-profile:v baseline",
        "-level 3.0",
        "-start_number 0",
        "-hls_time 3",
        "-hls_list_size 0",
        "-hls_segment_filename",
        path.join(outputDir, "segment_%03d.ts"),
        "-f hls",
      ])
      .on("end", async () => {
        console.log("FFmpeg finished processing. Now uploading to S3...");
        try {
          await uploadHLSFilesToS3(outputDir, "hls-output/");
          console.log("Upload complete.");
          await fs.unlink(originalVideoPath); // delete original video
          await fs.rm(outputDir, { recursive: true, force: true }); // delete HLS output folder
          console.log("🧹 Local files cleaned up.");
          resolve();
        } catch (err) {
          console.error("Upload failed:", err);
          reject(err);
        }
      })
      .on("error", (err) => {
        console.error("FFmpeg error:", err);
        reject(err);
      })
      .run();
  });
}

init();
