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
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import io.dcloud.uts.UTSAndroid

object NotificationScheduler {
  private const val CHANNEL_ID = "task_reminder"
  private const val TIMER_CHANNEL_ID = "focus_timer"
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

  /** 专注计时走静默低优先级渠道，不打断当前操作，只在通知栏常驻 */
  private fun ensureTimerChannel(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(TIMER_CHANNEL_ID) != null) return

    val channel = NotificationChannel(
      TIMER_CHANNEL_ID,
      "专注计时",
      NotificationManager.IMPORTANCE_LOW,
    )
    channel.description = "进行中的专注倒计时 / 正向计时"
    channel.setSound(null, null)
    channel.enableVibration(false)
    channel.setShowBadge(false)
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
    val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    notificationManager.cancel(requestCode(id))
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

  /** 结束提醒出现时顺手移除仍在通知栏的常驻计时卡 */
  fun cancelLiveTimer(context: Context) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.cancel(requestCode("focus-live"))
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

  /**
   * 进行中的专注通知：Android 自带 chronometer，时间由系统刷新，
   * App 切后台或进程被杀也能继续显示，不需要前台服务。
   */
  fun showTimer(
    id: String,
    title: String,
    body: String,
    mode: String,
    timestamp: Number,
    taskId: String,
  ) {
    val ctx = context() ?: return
    ensureTimerChannel(ctx)

    val launchIntent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
      ?: return
    launchIntent.putExtra("focusTimer", "1")
    launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    var flags = PendingIntent.FLAG_UPDATE_CURRENT
    if (Build.VERSION.SDK_INT >= 23) {
      flags = flags or PendingIntent.FLAG_IMMUTABLE
    }
    val contentIntent = PendingIntent.getActivity(
      ctx,
      requestCode(id),
      launchIntent,
      flags,
    )

    val appIcon = ctx.applicationInfo.icon
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      Notification.Builder(ctx, TIMER_CHANNEL_ID)
    } else {
      Notification.Builder(ctx).setPriority(Notification.PRIORITY_LOW)
    }

    builder
      .setSmallIcon(if (appIcon != 0) appIcon else android.R.drawable.ic_dialog_info)
      .setContentIntent(contentIntent)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setAutoCancel(false)
      .setShowWhen(false)
      .setCategory(Notification.CATEGORY_STOPWATCH)

    // 自定义布局：把系统 Chronometer 放在标题/说明下面，形成独立的大号倒计时。
    // 资源在 UTS 插件 res/layout 中，运行时用 getIdentifier 取 ID。
    val layoutId = ctx.resources.getIdentifier(
      "notification_focus_timer",
      "layout",
      ctx.packageName,
    )
    if (layoutId != 0 && Build.VERSION.SDK_INT >= 24) {
      val views = RemoteViews(ctx.packageName, layoutId)
      val titleId = ctx.resources.getIdentifier("focus_title", "id", ctx.packageName)
      val chronoId = ctx.resources.getIdentifier("focus_chronometer", "id", ctx.packageName)
      val staticId = ctx.resources.getIdentifier("focus_static", "id", ctx.packageName)

      if (titleId != 0) views.setTextViewText(titleId, title)

      if (mode == "paused") {
        if (chronoId != 0) views.setViewVisibility(chronoId, View.GONE)
        if (staticId != 0) {
          views.setViewVisibility(staticId, View.VISIBLE)
          views.setTextViewText(staticId, body)
        }
      } else {
        if (staticId != 0) views.setViewVisibility(staticId, View.GONE)
        if (chronoId != 0) {
          val nowWall = System.currentTimeMillis()
          val nowElapsed = SystemClock.elapsedRealtime()
          val delta = timestamp.toDouble().toLong() - nowWall
          views.setChronometer(chronoId, nowElapsed + delta, null, true)
          if (Build.VERSION.SDK_INT >= 24) {
            views.setChronometerCountDown(chronoId, mode == "countdown")
          }
        }
      }

      builder.setCustomContentView(views)
      if (Build.VERSION.SDK_INT >= 24) {
        builder.setCustomBigContentView(views)
        builder.setStyle(Notification.DecoratedCustomViewStyle())
      }
    } else {
      // 资源没有打包进来时退回标准通知，至少保留可用性
      builder.setContentTitle(title)
      builder.setContentText(body)
      if (mode == "paused") {
        builder.setShowWhen(false)
      } else {
        val whenAt = timestamp.toDouble().toLong()
        builder.setWhen(whenAt)
        builder.setShowWhen(true)
        builder.setUsesChronometer(true)
        if (Build.VERSION.SDK_INT >= 24) {
          builder.setChronometerCountDown(mode == "countdown")
        }
      }
    }

    val manager = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    try {
      val notification = builder.build()
      notification.flags = notification.flags or
        Notification.FLAG_NO_CLEAR or
        Notification.FLAG_ONGOING_EVENT
      manager.notify(requestCode(id), notification)
    } catch (_: Exception) {
      // 通知权限被拒绝时忽略，计时本身仍然可用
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
    if (id.startsWith("focus-break-") || id.startsWith("focus-end-")) {
      NotificationScheduler.cancelLiveTimer(context)
    }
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
