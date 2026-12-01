import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1764500000000 implements MigrationInterface {
  name = 'InitialSchema1764500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE OrgUnits (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_OrgUnits PRIMARY KEY,
        name NVARCHAR(150) NOT NULL,
        code NVARCHAR(30) NOT NULL CONSTRAINT UQ_OrgUnits_code UNIQUE
      )`);

    await q.query(`
      CREATE TABLE ActivityTypes (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ActivityTypes PRIMARY KEY,
        name NVARCHAR(100) NOT NULL CONSTRAINT UQ_ActivityTypes_name UNIQUE
      )`);

    await q.query(`
      CREATE TABLE Users (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Users PRIMARY KEY,
        orgUnitId INT NULL,
        email NVARCHAR(255) NOT NULL CONSTRAINT UQ_Users_email UNIQUE,
        passwordHash NVARCHAR(255) NOT NULL,
        fullName NVARCHAR(200) NOT NULL,
        phone NVARCHAR(30) NULL,
        role NVARCHAR(20) NOT NULL CONSTRAINT DF_Users_role DEFAULT 'PARTICIPANT',
        createdAt DATETIME2 NOT NULL CONSTRAINT DF_Users_createdAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_Users_OrgUnits FOREIGN KEY (orgUnitId) REFERENCES OrgUnits(id),
        CONSTRAINT CK_Users_role CHECK (role IN ('ORGANIZER', 'PARTICIPANT'))
      )`);

    await q.query(`
      CREATE TABLE Activities (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Activities PRIMARY KEY,
        orgUnitId INT NOT NULL,
        typeId INT NOT NULL,
        title NVARCHAR(200) NOT NULL,
        description NVARCHAR(MAX) NULL,
        location NVARCHAR(200) NULL,
        requirements NVARCHAR(MAX) NULL,
        capacity INT NOT NULL,
        minParticipants INT NOT NULL,
        enrolled INT NOT NULL CONSTRAINT DF_Activities_enrolled DEFAULT 0,
        registrationOpensAt DATETIME2 NOT NULL,
        registrationClosesAt DATETIME2 NOT NULL,
        startsAt DATETIME2 NOT NULL,
        status NVARCHAR(20) NOT NULL CONSTRAINT DF_Activities_status DEFAULT 'OPEN',
        rowVersion INT NOT NULL CONSTRAINT DF_Activities_rowVersion DEFAULT 1,
        createdAt DATETIME2 NOT NULL CONSTRAINT DF_Activities_createdAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_Activities_OrgUnits FOREIGN KEY (orgUnitId) REFERENCES OrgUnits(id),
        CONSTRAINT FK_Activities_ActivityTypes FOREIGN KEY (typeId) REFERENCES ActivityTypes(id),
        CONSTRAINT CK_Activities_capacity CHECK (capacity > 0),
        CONSTRAINT CK_Activities_min_le_capacity CHECK (minParticipants >= 0 AND minParticipants <= capacity),
        CONSTRAINT CK_Activities_enrolled CHECK (enrolled >= 0 AND enrolled <= capacity),
        CONSTRAINT CK_Activities_dates CHECK (registrationOpensAt < registrationClosesAt AND registrationClosesAt <= startsAt),
        CONSTRAINT CK_Activities_requirements_json CHECK (requirements IS NULL OR ISJSON(requirements) = 1),
        CONSTRAINT CK_Activities_status CHECK (status IN ('OPEN', 'CLOSED', 'CANCELED'))
      )`);

    await q.query(`
      CREATE TABLE Registrations (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Registrations PRIMARY KEY,
        userId INT NOT NULL,
        activityId INT NOT NULL,
        status NVARCHAR(20) NOT NULL CONSTRAINT DF_Registrations_status DEFAULT 'ACTIVE',
        createdAt DATETIME2 NOT NULL CONSTRAINT DF_Registrations_createdAt DEFAULT SYSUTCDATETIME(),
        canceledAt DATETIME2 NULL,
        CONSTRAINT FK_Registrations_Users FOREIGN KEY (userId) REFERENCES Users(id),
        CONSTRAINT FK_Registrations_Activities FOREIGN KEY (activityId) REFERENCES Activities(id),
        CONSTRAINT CK_Registrations_status CHECK (status IN ('ACTIVE', 'CANCELED'))
      )`);

    // Evita inscripciones dobles, pero permite reinscribirse después de cancelar.
    await q.query(`
      CREATE UNIQUE INDEX UX_Registrations_user_activity_active
      ON Registrations (userId, activityId)
      WHERE status = 'ACTIVE'`);
    await q.query(`CREATE INDEX IX_Registrations_activity ON Registrations (activityId, status)`);

    await q.query(`
      CREATE TABLE Announcements (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Announcements PRIMARY KEY,
        activityId INT NOT NULL,
        authorId INT NULL,
        title NVARCHAR(200) NOT NULL,
        body NVARCHAR(MAX) NOT NULL,
        publishedAt DATETIME2 NOT NULL CONSTRAINT DF_Announcements_publishedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_Announcements_Activities FOREIGN KEY (activityId) REFERENCES Activities(id),
        CONSTRAINT FK_Announcements_Users FOREIGN KEY (authorId) REFERENCES Users(id)
      )`);

    await q.query(`
      CREATE TABLE Notifications (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Notifications PRIMARY KEY,
        announcementId INT NOT NULL,
        userId INT NOT NULL,
        type NVARCHAR(30) NOT NULL CONSTRAINT DF_Notifications_type DEFAULT 'ANNOUNCEMENT',
        status NVARCHAR(20) NOT NULL CONSTRAINT DF_Notifications_status DEFAULT 'PENDING',
        sentAt DATETIME2 NULL,
        createdAt DATETIME2 NOT NULL CONSTRAINT DF_Notifications_createdAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_Notifications_Announcements FOREIGN KEY (announcementId) REFERENCES Announcements(id),
        CONSTRAINT FK_Notifications_Users FOREIGN KEY (userId) REFERENCES Users(id),
        CONSTRAINT CK_Notifications_type CHECK (type IN ('ANNOUNCEMENT', 'ACTIVITY_CANCELED')),
        CONSTRAINT CK_Notifications_status CHECK (status IN ('PENDING', 'SENT', 'FAILED'))
      )`);
    await q.query(`CREATE INDEX IX_Notifications_user ON Notifications (userId, createdAt)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE Notifications`);
    await q.query(`DROP TABLE Announcements`);
    await q.query(`DROP TABLE Registrations`);
    await q.query(`DROP TABLE Activities`);
    await q.query(`DROP TABLE Users`);
    await q.query(`DROP TABLE ActivityTypes`);
    await q.query(`DROP TABLE OrgUnits`);
  }
}
