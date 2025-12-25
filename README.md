# Smart Parking Lot System Design

## Objective
Design a low-level backend system for a smart parking lot handling vehicle entry/exit, spot allocation, and fee calculation.

## Core Features
1. **Spot Allocation**: Auto-assign spots based on vehicle size.
2. **Time Tracking**: Record entry/exit timestamps.
3. **Fee Calculation**: Variable rates based on duration and vehicle type.
4. **Concurrency**: Safe handling of parallel requests.

## Data Model (Schema Design)

We assume a relational database for persistence, though the implementation file will use in-memory structures for demonstration.

```mermaid
erDiagram
    PARKING_SPOT ||--o{ TICKET : "generates"
    VEHICLE ||--o{ TICKET : "associated with"
    
    PARKING_SPOT {
        uuid id PK
        int floor
        int spot_number
        enum type
        enum status
        uuid current_vehicle_id FK
    }
    
    TICKET {
        uuid id PK
        string vehicle_number
        enum vehicle_type
        uuid spot_id FK
        timestamp entry_time
        timestamp exit_time
        decimal amount
        enum status
    }

    VEHICLE {
        string license_plate PK
        enum type
    }
```

### Tables
1. **`parking_spots`**
   - `id`: PK, UUID
   - `floor`: Integer
   - `spot_number`: Integer
   - `type`: Enum (MOTORCYCLE, CAR, BUS)
   - `status`: Enum (AVAILABLE, OCCUPIED)
   - `vehicle_id`: FK (nullable)

2. **`tickets`**
   - `id`: PK, UUID
   - `vehicle_number`: String
   - `vehicle_type`: Enum
   - `spot_id`: FK
   - `entry_time`: Timestamp
   - `exit_time`: Timestamp (nullable)
   - `amount`: Decimal (nullable)
   - `status`: Enum (ACTIVE, PAID)

## Low-Level Design (Classes)

```mermaid
classDiagram
    class ParkingLot {
        -static instance: ParkingLot
        -Map spots
        -Map activeTickets
        +getInstance()
        +checkIn(Vehicle) Ticket
        +checkOut(ticketId) Ticket
    }

    class ParkingSpot {
        +String id
        +SpotType type
        +boolean isFree
        +int floor
    }

    class Vehicle {
        +String licensePlate
        +VehicleType type
    }

    class ParkingTicket {
        +String id
        +Date entryTime
        +Date exitTime
        +double amount
    }

    class FeeStrategy {
        <<Interface>>
        +calculateFee(ticket)
    }

    class HourlyFeeStrategy {
        +calculateFee(ticket)
    }
    
    ParkingLot "1" *-- "many" ParkingSpot
    ParkingLot "1" o-- "many" ParkingTicket
    ParkingLot ..> FeeStrategy : uses
    FeeStrategy <|.. HourlyFeeStrategy : implements
    ParkingSpot o-- Vehicle : occupies
```

### Enums
- `VehicleType`: CAR, TRUCK, ELECTRIC, VAN, MOTORBIKE
- `SpotType`: COMPACT, LARGE, HANDICAPPED, MOTORCYCLE

### Core Classes
- **`Vehicle`**: Base class containing license plate and type.
- **`ParkingSpot`**: Represents a physical location. Tracks availability and current vehicle.
- **`ParkingTicket`**: Represents the transaction.
- **`ParkingLot`**: Singleton facade to manage the system.
- **`ParkingDisplayBoard`**: Real-time availability view.

### Interfaces / Strategies
- **`ParkingAssignmentStrategy`**: Determines the logic for spot selection (e.g., *Nearest to Entrance*, *Lowest Floor First*).
- **`FeeCalculationStrategy`**: Determines logic for pricing (e.g., *Flat Rate*, *Hourly Rate*, *Weekend Surcharge*).

## Algorithms & concurrency

### Spot Allocation
We use a **Min-Heap** or **TreeSet** per vehicle type to store free parking spots ordered by distance/floor.
- *Allocation*: Polling the top of the heap takes O(1) or O(log N).
- *Deallocation*: Adding back to the heap takes O(log N).

### Concurrency Handling

To handle entering/exiting vehicles:

```mermaid
sequenceDiagram
    participant User
    participant System
    participant Database

    User->>System: Entry Request (Vehicle)
    System->>System: findAvailableSpot(VehicleType)
    
    alt Spot Found
        System->>Database: Acquire Lock (Start Transaction)
        Database-->>System: Locked
        System->>Database: Verify Spot Still Free
        
        alt Still Free
            System->>Database: Create Ticket
            System->>Database: Update Spot Status (Occupied)
            System->>Database: Commit Transaction
            System-->>User: Grant Entry (Ticket ID)
        else Taken by other thread
            System->>Database: Rollback
            System-->>User: Retry / Full
        end
    else No Spot
        System-->>User: Deny Entry (Full)
    end
```

1. **Database Level**: Use `SELECT ... FOR UPDATE` (Pessimistic Locking) when allocating a spot row to prevent double-booking.
2. **Application Level**: Use a `Mutex` or `Semaphore` for critical sections if running in a shared-memory environment (less relevant for stateless backend, but modeled in the code).

## Implementation Details
The provided TypeScript implementation uses an in-memory data structure with an optional `locking` simulation to demonstrate concurrency safety.
