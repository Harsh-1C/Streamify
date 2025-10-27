import {
  ReceiveMessageCommand,
  SQSClient,
  DeleteMessageCommand,
} from "@aws-sdk/client-sqs";
import { ECSClient, LaunchType, RunTaskCommand } from "@aws-sdk/client-ecs";
import type { S3Event } from "aws-lambda";

const client = new SQSClient({
  region: "ap-south-1",
  credentials: {
    accessKeyId: "",
    secretAccessKey: "",
  },
});

const ecsClient = new ECSClient({
  region: "ap-south-1",
  credentials: {
    accessKeyId: "",
    secretAccessKey: "",
  },
});

async function init() {
  const command = new ReceiveMessageCommand({
    QueueUrl:
      "https://sqs.ap-south-1.amazonaws.com/962595532029/TempRawVideoS3Queue",
    MaxNumberOfMessages: 1,
    WaitTimeSeconds: 20,
  });

  while (true) {
    const { Messages } = await client.send(command);
    if (!Messages) {
      console.log("No Message in queue");
      continue;
    }

    try {
      for (const message of Messages) {
        const { MessageId, Body } = message;
        console.log("Message Receieved", { MessageId, Body });
        if (!Body) continue;

        const event = JSON.parse(Body) as S3Event;

        if ("Service" in event && "Event" in event) {
          if (event.Event == "s3:TestEvent") {
            await client.send(
              new DeleteMessageCommand({
                QueueUrl:
                  "https://sqs.ap-south-1.amazonaws.com/962595532029/TempRawVideoS3Queue",
                ReceiptHandle: message.ReceiptHandle,
              })
            );
            continue;
          }
        }

        for (const record of event.Records) {
          const { s3 } = record;
          const {
            bucket,
            object: { key },
          } = s3;

          const runTaskCommand = new RunTaskCommand({
            taskDefinition:
              "arn:aws:ecs:ap-south-1:962595532029:task-definition/video-hls",
            cluster:
              "arn:aws:ecs:ap-south-1:962595532029:cluster/cool-bat-gsun8l",
            launchType: "FARGATE",
            networkConfiguration: {
              awsvpcConfiguration: {
                assignPublicIp: "ENABLED",
                securityGroups: ["sg-0f141f5cc7d65fcd3"],
                subnets: [
                  "subnet-0b445be4315b2ca61",
                  "subnet-0848623e7bd26e1b4",
                  "subnet-00845895b9d0ba5ff",
                ],
              },
            },
            overrides: {
              containerOverrides: [
                {
                  name: "video-convertor",
                  environment: [
                    {
                      name: "BUCKET_NAME",
                      value: bucket.name,
                    },
                    { name: "KEY", value: key },
                  ],
                },
              ],
            },
          });

          await ecsClient.send(runTaskCommand);
          await client.send(
            new DeleteMessageCommand({
              QueueUrl:
                "https://sqs.ap-south-1.amazonaws.com/962595532029/TempRawVideoS3Queue",
              ReceiptHandle: message.ReceiptHandle,
            })
          );
        }
      }
    } catch (error) {
      console.log("Error: ", error);
    }
  }
}

init();
