package com.listdungeon.notify

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import io.dcloud.uts.UTSAndroid

object NotificationScheduler {
  private const val CHANNEL_ID = "task_reminder"
  private const val PREFS = "listdungeon_reminders"
  private const val SEP = "\u0001"
  private const val ACTION = "com.listdungeon.notify.REMINDER"

  private var appContext: Context? = null

  private fun activity(): Activity? = UTSAndroid.getUniActivity()

  /** 应用上下文：Activity 不在前台时也能拿到。 */
  private fun context(): Context? {
    val act = UTSAndroid.getUniActivity()
    if (act != null) appContext = act.applicationContext
    return appContext
  }

  private fun requestCode(id: String): Int = id.hashCode()

  private fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return

    val channel = NotificationChannel(
      CHANNEL_ID,
      "任务提醒",
      NotificationManager.IMPORTANCE_HIGH,
    )
    channel.description = "ListDungeon 待办提醒"
    channel.enableVibration(true)
    manager.createNotificationChannel(channel)
  }

  private fun pendingIntent(
    context: Context,
    id: String,
    title: String,
    body: String,
    taskId: String,
  ): PendingIntent {
    val intent = Intent(context, ReminderReceiver::class.java).apply {
      action = ACTION
      putExtra("id", id)
      putExtra("title", title)
      putExtra("body", body)
      putExtra("taskId", taskId)
    }
    var flags = PendingIntent.FLAG_UPDATE_CURRENT
    if (Build.VERSION.SDK_INT >= 23) {
      flags = flags or PendingIntent.FLAG_IMMUTABLE
    }
    return PendingIntent.getBroadcast(context, requestCode(id), intent, flags)
  }

  private fun setAlarm(
    context: Context,
    id: String,
    title: String,
    body: String,
    triggerAt: Long,
    taskId: String,
  ) {
    val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val pending = pendingIntent(context, id, title, body, taskId)

    try {
      if (Build.VERSION.SDK_INT >= 31 && !manager.canScheduleExactAlarms()) {
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
        return
      }
      if (Build.VERSION.SDK_INT >= 23) {
        manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
      } else {
        manager.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pending)
      }
    } catch (_: SecurityException) {
      if (Build.VERSION.SDK_INT >= 23) {
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
      } else {
        manager.set(AlarmManager.RTC_WAKEUP, triggerAt, pending)
      }
    }
  }

  private fun persist(
    context: Context,
    id: String,
    title: String,
    body: String,
    triggerAt: Long,
    taskId: String,
  ) {
    val value = listOf(title, body, triggerAt.toString(), taskId).joinToString(SEP)
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .putString("r_$id", value)
      .apply()
  }

  fun schedule(id: String, title: String, body: String, timestamp: Number, taskId: String) {
    val ctx = context() ?: return
    ensureChannel(ctx)
    val triggerAt = timestamp.toDouble().toLong()
    if (triggerAt <= System.currentTimeMillis()) {
      show(ctx, id, title, body, taskId)
      return
    }
    setAlarm(ctx, id, title, body, triggerAt, taskId)
    persist(ctx, id, title, body, triggerAt, taskId)
  }

  fun cancel(id: String) {
    val ctx = context() ?: return
    cancelInternal(ctx, id)
  }

  private fun cancelInternal(context: Context, id: String) {
    val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val intent = Intent(context, ReminderReceiver::class.java).apply {
      action = ACTION
    }
    var flags = PendingIntent.FLAG_UPDATE_CURRENT
    if (Build.VERSION.SDK_INT >= 23) {
      flags = flags or PendingIntent.FLAG_IMMUTABLE
    }
    manager.cancel(PendingIntent.getBroadcast(context, requestCode(id), intent, flags))
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .remove("r_$id")
      .apply()
  }

  fun cancelAll() {
    val ctx = context() ?: return
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    for (key in prefs.all.keys) {
      if (key.startsWith("r_")) {
        cancelInternal(ctx, key.removePrefix("r_"))
      }
    }
    val manager = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.cancelAll()
  }

  fun requestPermission() {
    val act = activity() ?: return
    if (Build.VERSION.SDK_INT < 33) return
    act.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 10021)
  }

  fun show(
    context: Context,
    id: String,
    title: String,
    body: String,
    taskId: String,
  ) {
    ensureChannel(context)

    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: return
    launchIntent.putExtra("taskId", taskId)
    launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    var flags = PendingIntent.FLAG_UPDATE_CURRENT
    if (Build.VERSION.SDK_INT >= 23) {
      flags = flags or PendingIntent.FLAG_IMMUTABLE
    }
    val contentIntent = PendingIntent.getActivity(
      context,
      requestCode(id),
      launchIntent,
      flags,
    )

    val appIcon = context.applicationInfo.icon
    val notification = try {
      buildNotification(
        context,
        if (appIcon != 0) appIcon else android.R.drawable.ic_dialog_info,
        title,
        body,
        contentIntent,
      )
    } catch (_: Exception) {
      buildNotification(
        context,
        android.R.drawable.ic_dialog_info,
        title,
        body,
        contentIntent,
      )
    }

    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    try {
      manager.notify(requestCode(id), notification)
    } catch (_: Exception) {
      // 通知权限被拒绝时忽略，避免崩溃
    }
  }

  private fun buildNotification(
    context: Context,
    icon: Int,
    title: String,
    body: String,
    contentIntent: PendingIntent,
  ): Notification {
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      Notification.Builder(context, CHANNEL_ID)
    } else {
      Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH)
    }
    return builder
      .setSmallIcon(icon)
      .setContentTitle(title)
      .setContentText(body)
      .setContentIntent(contentIntent)
      .setAutoCancel(true)
      .build()
  }

  fun rescheduleAll(context: Context) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    for ((key, raw) in prefs.all) {
      if (!key.startsWith("r_") || raw !is String) continue
      val parts = raw.split(SEP)
      if (parts.size < 4) continue
      val id = key.removePrefix("r_")
      val title = parts[0]
      val body = parts[1]
      val triggerAt = parts[2].toLongOrNull() ?: continue
      val taskId = parts[3]
      if (triggerAt <= System.currentTimeMillis()) {
        show(context, id, title, body, taskId)
        prefs.edit().remove(key).apply()
      } else {
        setAlarm(context, id, title, body, triggerAt, taskId)
      }
    }
  }
}

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != "com.listdungeon.notify.REMINDER") return
    val id = intent.getStringExtra("id") ?: return
    val title = intent.getStringExtra("title") ?: "冒险任务提醒"
    val body = intent.getStringExtra("body") ?: ""
    val taskId = intent.getStringExtra("taskId") ?: ""

    NotificationScheduler.show(context, id, title, body, taskId)
    context.getSharedPreferences("listdungeon_reminders", Context.MODE_PRIVATE)
      .edit()
      .remove("r_$id")
      .apply()
  }
}

class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
    NotificationScheduler.rescheduleAll(context)
  }
}
