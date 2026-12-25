function formatEvent(event) {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    dateTime: event.dateTime,
    location: event.location,
    capacity: event.capacity,
    bookedSeats: event.bookedSeats,
    availableSeats: Math.max(0, event.capacity - event.bookedSeats),
    status: event.status,
    createdBy: event.createdBy,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    ...(event.creator ? { creator: event.creator } : {}),
  };
}

function formatPublicEvent(event) {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    dateTime: event.dateTime,
    location: event.location,
    capacity: event.capacity,
    bookedSeats: event.bookedSeats,
    availableSeats: Math.max(0, event.capacity - event.bookedSeats),
    status: event.status,
    ...(event.creator ? { creator: event.creator } : {}),
  };
}

module.exports = {
  formatEvent,
  formatPublicEvent,
};
