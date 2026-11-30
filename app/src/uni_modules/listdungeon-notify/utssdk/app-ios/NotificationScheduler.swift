import Foundation
import UserNotifications
import DCloudUTSFoundation

public class ListDungeonNotificationScheduler: NSObject, UNUserNotificationCenterDelegate {
  public static let shared = ListDungeonNotificationScheduler()
  private static var configured = false

  private static func setup() {
    if configured { return }
    configured = true
    UNUserNotificationCenter.current().delegate = shared
  }

  public static func requestPermission() {
    setup()
    UNUserNotificationCenter.current().requestAuthorization(
      options: [.alert, .sound, .badge]
    ) { _, _ in }
  }

  public static func schedule(
    _ id: String,
    _ title: String,
    _ body: String,
    _ timestamp: NSNumber,
    _ taskId: String
  ) {
    setup()
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    content.sound = .default
    content.userInfo = ["taskId": taskId]

    let seconds = max(1, timestamp.doubleValue / 1000.0 - Date().timeIntervalSince1970)
    let trigger = UNTimeIntervalNotificationTrigger(
      timeInterval: seconds,
      repeats: false
    )
    let request = UNNotificationRequest(
      identifier: "task-\(id)",
      content: content,
      trigger: trigger
    )
    UNUserNotificationCenter.current().add(request, withCompletionHandler: nil)
  }

  public static func cancel(_ id: String) {
    let identifiers = ["task-\(id)"]
    // 只撤销未触发的通知，已展示的提醒不主动清掉
    UNUserNotificationCenter.current()
      .removePendingNotificationRequests(withIdentifiers: identifiers)
  }

  public static func cancelAll() {
    UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
    UNUserNotificationCenter.current().removeAllDeliveredNotifications()
  }

  public func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler:
      @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    if #available(iOS 14.0, *) {
      completionHandler([.banner, .list, .sound])
    } else {
      completionHandler([.alert, .sound])
    }
  }
}
