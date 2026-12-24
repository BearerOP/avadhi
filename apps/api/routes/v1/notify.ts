  import { Router } from "express";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import prismaClient from "store/client";
import { sendMail } from "../../utils/notifier";
import { generateDowntimeAlertHTML } from "../../utils/email-templates";
import type { DowntimeAlertData } from "../../utils/email-templates";

const notifyRouter = Router();

notifyRouter.post("/sms",nextAuthSessionAuth, async (req, res) => {
  try {
    const { message, number } = req.body;
    console.log(message, number);
    res.status(200).json({ message: "Message received" });
  } catch (error) {
    console.error("SMS notification error:", error);
    res.status(500).json({ message: "Failed to send SMS" });
  }
});

// Only the worker calls this. It proves itself with NOTIFY_SECRET, so the route
// cannot be used by anyone else to send mail. Without a secret configured it
// stays open on a development machine and closed in production.
const NOTIFY_SECRET = process.env.NOTIFY_SECRET || "";

notifyRouter.post("/email", async (req, res) => {
  try { 
    const givenSecret = req.get("x-notify-secret") || "";
    const allowed = NOTIFY_SECRET
      ? givenSecret === NOTIFY_SECRET
      : process.env.NODE_ENV !== "production";
    if (!allowed) {
      res.status(401).json({ message: "Not allowed" });
      return;
    }

    // Extract data from request body
    const { 
      error, 
      currentStatus, 
      statusCode, 
      statusText, 
      region, 
      website, 
      detectedAt, 
      affectedTicks,
      serviceName,
      checkName,
      targetUrl,
      environment,
      outageDuration,
      outageSeconds,
      incidentId,
      uptime24h,
      uptime30d,
      notes,
      userEmail
    } = req.body;

    // const alertMail = await prismaClient.user.findUnique({
    //   where: {
    //     id: user.id
    //   }
    // });

    // Prepare data for the email template
    const emailData: Partial<DowntimeAlertData> = {
      service_name: serviceName || website || "Unknown Service",
      detected_at: detectedAt || new Date().toISOString(),
      timezone: "UTC",
      incident_id: incidentId || Math.random().toString(36).substr(2, 9),
      check_name: checkName || "Health Check",
      target_url: targetUrl || website || "Unknown URL",
      region: region || "Global",
      environment: environment || "Production",
      outage_duration_human: outageDuration || "Unknown",
      outage_duration_seconds: outageSeconds || 0,
      current_status: currentStatus || "DOWN",
      status_code: statusCode || 500,
      error_summary: error || statusText || "Service is not responding",
      affected_checks: affectedTicks || "Primary health check",
      uptime_24h: uptime24h || "Unknown",
      uptime_30d: uptime30d || "Unknown",
      notes_or_preliminary_rca: notes || "We are investigating this issue and will provide updates as they become available.",
      org_name: "Avadhi v0.1",
      org_address: "avadhi.bearerop.in"
    };

    const subject = `${emailData.service_name} - Downtime Alert`;
    const html = generateDowntimeAlertHTML(emailData);
    const text = `Downtime Alert: ${emailData.service_name} is DOWN. Status: ${emailData.current_status} (${emailData.status_code}). Error: ${emailData.error_summary}. Detected at: ${emailData.detected_at}`;

    // A website whose owner has no address on file has nobody to alert.
    if (!userEmail) {
      res.status(200).json({ message: "No address to alert, nothing sent" });
      return;
    }

    const sent = await sendMail(userEmail, subject, text, html);
    if (!sent) {
      res.status(502).json({ message: "Mail could not be sent" });
      return;
    }

    res.status(200).json({ 
      message: "Mail sent successfully",
    });
  } catch (error) {
    console.error("Email notification error:", error);
    res.status(500).json({ message: "Failed to send email" });
  }
});

// Test endpoint to preview the email template without authentication
notifyRouter.get("/email/preview", async (req, res) => {
  try {
    // Sample data for testing
    const sampleData: Partial<DowntimeAlertData> = {
      service_name: "My Website",
      detected_at: new Date().toISOString(),
      timezone: "UTC",
      incident_id: "INC-123456",
      check_name: "Homepage Health Check",
      target_url: "https://mywebsite.com",
      region: "US-East",
      environment: "Production",
      outage_duration_human: "5 minutes",
      outage_duration_seconds: 300,
      current_status: "DOWN",
      status_code: 503,
      error_summary: "Connection timeout after 30 seconds",
      affected_checks: "Homepage, API Health Check",
      uptime_24h: "99.2%",
      uptime_30d: "99.8%",
      notes_or_preliminary_rca: "Our monitoring detected connectivity issues with the primary server. The team is investigating the root cause and will provide updates shortly.",
      org_name: "Avadhi Monitoring",
      org_address: "monitoring@avadhi.com"
    };

    const html = generateDowntimeAlertHTML(sampleData);
    
    // Return as HTML content type for browser preview
    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (error) {
    console.error("Email preview error:", error);
    res.status(500).json({ message: "Failed to generate email preview" });
  }
});

export default notifyRouter;