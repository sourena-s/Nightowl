package io.github.sourena_s.tesseract;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Twice a day, with any network and the battery not low, checks what the user follows and notifies about new papers. */
public class FeedJob extends JobService {

    private static final int JOB_ID = 4711;

    static void schedule(Context context, boolean on) {
        JobScheduler js = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        if (!on) {
            js.cancel(JOB_ID);
            return;
        }
        // the same job already waiting: left as it is (scheduling again would start its wait afresh at every launch)
        JobInfo had = js.getPendingJob(JOB_ID);
        if (had != null && had.isPeriodic() && had.getIntervalMillis() == 12L * 3600 * 1000) return;
        JobInfo info = new JobInfo.Builder(JOB_ID, new ComponentName(context, FeedJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setRequiresBatteryNotLow(true)
                .setPeriodic(12L * 3600 * 1000, 2L * 3600 * 1000)
                .setPersisted(true)
                .build();
        js.schedule(info);
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        final Context app = getApplicationContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    int added = Feed.check(app, false, "Tesseract (Android reference manager)");
                    if (added > 0) Feed.notifyPapers(app);
                } catch (Throwable ignored) {
                    // try again next time
                }
                jobFinished(params, false);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }
}
