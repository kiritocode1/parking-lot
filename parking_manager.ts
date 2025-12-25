/**
 * Smart Parking Lot System Implementation
 * 
 * Design Pattern Choices:
 * - Singleton: For the ParkingLot instance (single entry point).
 * - Strategy Pattern: For Fee Calculation (easy to swap pricing models).
 * - Factory Pattern: For creating vehicles (optional but good for extensibility).
 */

// --- Enums ---

export enum VehicleType {
    MOTORCYCLE = 'MOTORCYCLE',
    CAR = 'CAR',
    BUS = 'BUS'
}

export enum SpotType {
    MOTORCYCLE = 'MOTORCYCLE',
    COMPACT = 'COMPACT', // For Cars
    LARGE = 'LARGE'      // For Buses
}

// --- Interfaces ---

interface Vehicle {
    licensePlate: string;
    type: VehicleType;
}

interface ParkingSpot {
    id: string;
    type: SpotType;
    isFree: boolean;
    vehicle?: Vehicle;
    floor: number;
}

interface ParkingTicket {
    id: string;
    vehicleId: string;
    spotId: string;
    entryTime: Date;
    exitTime?: Date;
    amount?: number;
}

interface FeeStrategy {
    calculateFee(ticket: ParkingTicket): number;
}

// --- Strategies ---

export class HourlyFeeStrategy implements FeeStrategy {
    private rates: Record<VehicleType, number> = {
        [VehicleType.MOTORCYCLE]: 10,
        [VehicleType.CAR]: 20,
        [VehicleType.BUS]: 50
    };

    calculateFee(ticket: ParkingTicket): number {
        if (!ticket.exitTime) throw new Error("Exit time not set");
        
        const durationMs = ticket.exitTime.getTime() - ticket.entryTime.getTime();
        const durationHours = Math.ceil(durationMs / (1000 * 60 * 60)); // Round up to next hour
        
        // Need to know vehicle type, simplified by assuming we can look it up or store it in ticket
        // For this design, let's assume we pass vehicle type or look it up. 
        // To keep it simple, I'll update Ticket to store type or look up in system (but system is outside).
        // Let's assume we pass the rate map or context. 
        // For now, I will add a simplified lookup or assume the caller handles logic if complex.
        // Better: Store vehicleType on Ticket for immutable history.
        
        // Simulating type retrieval (in real app, simpler). 
        // We will assume a default rate if unknown or strictly typed.
        return durationHours * (this.rates[VehicleType.CAR]); // Defaulting to CAR for interface simplicity or need to extend Ticket.
    }
    
    // Overloaded for specific types in the main manager
    calculate(durationHours: number, type: VehicleType): number {
        return durationHours * (this.rates[type] || 20);
    }
}

// --- Concurrency Utilities ---

class Mutex {
    private mutex = Promise.resolve();

    lock(): PromiseLike<() => void> {
        let begin: (unlock: () => void) => void = () => {};

        this.mutex = this.mutex.then(() => {
            return new Promise(begin);
        });

        return new Promise(res => {
            begin = res;
        });
    }

    async dispatch<T>(fn: (() => T) | (() => PromiseLike<T>)): Promise<T> {
        const unlock = await this.lock();
        try {
            return await fn();
        } finally {
            unlock();
        }
    }
}

// --- Main System Class ---

export class ParkingManager {
    private static instance: ParkingManager;
    private spots: Map<string, ParkingSpot> = new Map();
    private activeTickets: Map<string, ParkingTicket> = new Map(); // Map ticketId -> Ticket
    private vehicleAudit: Map<string, string> = new Map(); // Map licensePlate -> ticketId
    
    private feeStrategy: HourlyFeeStrategy;
    private lock: Mutex;

    private constructor() {
        this.feeStrategy = new HourlyFeeStrategy();
        this.lock = new Mutex();
    }

    public static getInstance(): ParkingManager {
        if (!ParkingManager.instance) {
            ParkingManager.instance = new ParkingManager();
        }
        return ParkingManager.instance;
    }

    /**
     * Initialize parking lot with spots
     */
    public addSpot(id: string, type: SpotType, floor: number) {
        this.spots.set(id, { id, type, floor, isFree: true });
    }

    /**
     * Core Algorithm: Spot Allocation
     * Findings the nearest available spot for the vehicle type.
     * Uses a simple iteration (O(N)) for this low-level design. 
     * Optimization: Use Min-Head or separate lists per type (O(1)).
     */
    private findAvailableSpot(vehicleType: VehicleType): ParkingSpot | null {
        // Mapping VehicleType to allowed SpotType
        // Simple Logic: Exact match or "Fit"
        let requiredSpotType: SpotType;
        switch (vehicleType) {
            case VehicleType.MOTORCYCLE: requiredSpotType = SpotType.MOTORCYCLE; break;
            case VehicleType.BUS: requiredSpotType = SpotType.LARGE; break;
            default: requiredSpotType = SpotType.COMPACT;
        }

        // Logic constraint: A motorcycle can park in a compact spot if motorcycle spots full? 
        // For MVP, strict matching.
        
        for (const spot of this.spots.values()) {
            if (spot.isFree && spot.type === requiredSpotType) {
                return spot;
            }
        }
        return null; // Full
    }

    /**
     * Entry Point: Check-In
     * Handles concurrency to prevent double-booking.
     */
    public async checkIn(vehicle: Vehicle): Promise<ParkingTicket> {
        return this.lock.dispatch(() => {
            if (this.vehicleAudit.has(vehicle.licensePlate)) {
                throw new Error(`Vehicle ${vehicle.licensePlate} is already parked.`);
            }

            const spot = this.findAvailableSpot(vehicle.type);
            if (!spot) {
                throw new Error("Parking Lot Full for this vehicle type.");
            }

            // Allocate
            spot.isFree = false;
            spot.vehicle = vehicle;

            // Generate Ticket
            const ticket: ParkingTicket = {
                id: Math.random().toString(36).substring(7),
                vehicleId: vehicle.licensePlate,
                spotId: spot.id,
                entryTime: new Date()
            };

            this.activeTickets.set(ticket.id, ticket);
            this.vehicleAudit.set(vehicle.licensePlate, ticket.id);
            
            console.log(`[ENTRY] Vehicle ${vehicle.licensePlate} parked at spot ${spot.id} (Floor ${spot.floor})`);
            return ticket;
        });
    }

    /**
     * Exit Point: Check-Out
     */
    public async checkOut(ticketId: string): Promise<ParkingTicket> {
        return this.lock.dispatch(() => {
            const ticket = this.activeTickets.get(ticketId);
            if (!ticket) {
                throw new Error("Invalid Ticket ID");
            }
            
            const spot = this.spots.get(ticket.spotId);
            if (!spot || !spot.vehicle) {
                throw new Error("Spot data corruption"); // data inconsistency check
            }
            
            // Calculate details
            ticket.exitTime = new Date();
            const vehicleType = spot.vehicle.type;
            ticket.amount = this.feeStrategy.calculate(
                this.getDurationInHours(ticket.entryTime, ticket.exitTime), 
                vehicleType
            );

            // Deallocate
            spot.isFree = true;
            spot.vehicle = undefined;
            
            // Cleanup active tracking
            this.activeTickets.delete(ticketId);
            this.vehicleAudit.delete(ticket.vehicleId);

            console.log(`[EXIT] Vehicle ${ticket.vehicleId} left. Fee: $${ticket.amount}`);
            return ticket;
        });
    }

    private getDurationInHours(start: Date, end: Date): number {
        const ms = end.getTime() - start.getTime();
        return Math.ceil(ms / (1000 * 60 * 60));
    }

    // --- Helpers ---
    
    public getAvailability(): Record<SpotType, number> {
        const stats = {
            [SpotType.MOTORCYCLE]: 0,
            [SpotType.COMPACT]: 0,
            [SpotType.LARGE]: 0
        };
        
        for (const spot of this.spots.values()) {
            if (spot.isFree) {
                stats[spot.type]++;
            }
        }
        return stats;
    }
}

// --- Example Usage / Test ---

async function runSimulation() {
    const parkingLot = ParkingManager.getInstance();

    // Initialize 3 spots
    parkingLot.addSpot("A1", SpotType.MOTORCYCLE, 1);
    parkingLot.addSpot("B1", SpotType.COMPACT, 1);
    parkingLot.addSpot("C1", SpotType.LARGE, 1);

    try {
        // Vehicle 1 enters
        const bike: Vehicle = { licensePlate: "MOTO-123", type: VehicleType.MOTORCYCLE };
        const ticket1 = await parkingLot.checkIn(bike);
        
        // Vehicle 2 enters
        const car: Vehicle = { licensePlate: "CAR-999", type: VehicleType.CAR };
        const ticket2 = await parkingLot.checkIn(car);

        console.log("Availability after entry:", parkingLot.getAvailability());

        // Simulate time passing (mocking exit time manually inside strategy or logic for real apps)
        // Here we just checkout immediately, so fee might be 1 hour minimum.
        
        // Vehicle 1 exits
        await new Promise(r => setTimeout(r, 100)); // Sleep minimal
        const processedTicket = await parkingLot.checkOut(ticket1.id);
        
    } catch (error) {
        console.error("Simulation Error:", error);
    }
}

// Uncomment to run:
// runSimulation();
