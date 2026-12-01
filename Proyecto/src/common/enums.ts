export enum Role {
  ORGANIZER = 'ORGANIZER',
  PARTICIPANT = 'PARTICIPANT',
}

export enum ActivityStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
  CANCELED = 'CANCELED',
}

export enum RegistrationStatus {
  ACTIVE = 'ACTIVE',
  CANCELED = 'CANCELED',
}

export enum NotificationType {
  ANNOUNCEMENT = 'ANNOUNCEMENT',
  ACTIVITY_CANCELED = 'ACTIVITY_CANCELED',
}

export enum NotificationStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
}
