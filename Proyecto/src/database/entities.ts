import { ActivityType } from '../activity-types/activity-type.entity';
import { Activity } from '../activities/activity.entity';
import { Announcement } from '../announcements/announcement.entity';
import { Notification } from '../notifications/notification.entity';
import { OrgUnit } from '../org-units/org-unit.entity';
import { Registration } from '../registrations/registration.entity';
import { User } from '../users/user.entity';

export const entities = [
  OrgUnit,
  User,
  ActivityType,
  Activity,
  Registration,
  Announcement,
  Notification,
];
